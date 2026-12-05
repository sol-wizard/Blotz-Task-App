using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Tasks.Commands.DeadlineTasks;
using BlotzTask.Modules.Tasks.Domain.Entities;
using BlotzTask.Shared.Exceptions;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Tests.Commands;

public class DeleteDeadlineTaskTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly DeleteDeadlineTaskCommandHandler _handler;

    public DeleteDeadlineTaskTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _handler = new DeleteDeadlineTaskCommandHandler(
            _context,
            TestDbContextFactory.CreateLogger<DeleteDeadlineTaskCommandHandler>());
    }

    [Fact]
    public async Task Handle_TaskOwnedByAnotherUser_ThrowsNotFoundAndKeepsDeadline()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        var task = await CreateDeadlineTaskAsync(ownerId);

        // Act
        var act = () => _handler.Handle(new DeleteDeadlineTaskCommand
        {
            TaskId = task.Id,
            UserId = otherUserId
        }, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>(
            because: "another user's deadline must look like it does not exist");
        (await DeadlineExistsAsync(task.Id)).Should().BeTrue(
            because: "another user must not be able to delete the owner's data");
    }

    [Fact]
    public async Task Handle_OwnTask_DeletesDeadline()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var task = await CreateDeadlineTaskAsync(ownerId);

        // Act
        await _handler.Handle(new DeleteDeadlineTaskCommand
        {
            TaskId = task.Id,
            UserId = ownerId
        }, CancellationToken.None);

        // Assert
        (await DeadlineExistsAsync(task.Id)).Should().BeFalse(
            because: "owners can still delete their own deadline");
    }

    private async Task<TaskItem> CreateDeadlineTaskAsync(Guid userId)
    {
        var due = new DateTimeOffset(2026, 6, 1, 9, 0, 0, TimeSpan.Zero);
        var task = await _seeder.CreateTaskAsync(userId, "Hand in assignment", due, due);
        _context.TaskDeadlines.Add(new TaskDeadline { TaskItem = task, DueAt = due });
        await _context.SaveChangesAsync();
        return task;
    }

    private Task<bool> DeadlineExistsAsync(int taskId) =>
        _context.TaskDeadlines.AsNoTracking().AnyAsync(d => d.TaskItemId == taskId);
}
