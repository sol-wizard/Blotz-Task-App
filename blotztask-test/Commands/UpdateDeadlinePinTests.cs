using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Tasks.Commands.DeadlineTasks;
using BlotzTask.Modules.Tasks.Domain.Entities;
using BlotzTask.Shared.Exceptions;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Tests.Commands;

public class UpdateDeadlinePinTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly UpdateDeadlinePinCommandHandler _handler;

    public UpdateDeadlinePinTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _handler = new UpdateDeadlinePinCommandHandler(
            _context,
            TestDbContextFactory.CreateLogger<UpdateDeadlinePinCommandHandler>());
    }

    [Fact]
    public async Task Handle_TaskOwnedByAnotherUser_ThrowsNotFoundAndKeepsPin()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        var task = await CreateDeadlineTaskAsync(ownerId);

        // Act
        var act = () => _handler.Handle(new UpdateDeadlinePinCommand
        {
            TaskId = task.Id,
            IsPinned = true,
            UserId = otherUserId
        }, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>(
            because: "another user's deadline must look like it does not exist");
        (await IsPinnedAsync(task.Id)).Should().BeFalse(
            because: "another user must not be able to change the owner's data");
    }

    [Fact]
    public async Task Handle_OwnTask_PinsDeadline()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var task = await CreateDeadlineTaskAsync(ownerId);

        // Act
        await _handler.Handle(new UpdateDeadlinePinCommand
        {
            TaskId = task.Id,
            IsPinned = true,
            UserId = ownerId
        }, CancellationToken.None);

        // Assert
        (await IsPinnedAsync(task.Id)).Should().BeTrue(
            because: "owners can still pin their own deadline");
    }

    private async Task<TaskItem> CreateDeadlineTaskAsync(Guid userId)
    {
        var due = new DateTimeOffset(2026, 6, 1, 9, 0, 0, TimeSpan.Zero);
        var task = await _seeder.CreateTaskAsync(userId, "Hand in assignment", due, due);
        _context.TaskDeadlines.Add(new TaskDeadline { TaskItem = task, DueAt = due });
        await _context.SaveChangesAsync();
        return task;
    }

    private Task<bool> IsPinnedAsync(int taskId) =>
        _context.TaskDeadlines.AsNoTracking()
            .Where(d => d.TaskItemId == taskId)
            .Select(d => d.IsPinned)
            .SingleAsync();
}
