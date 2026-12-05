using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Tasks.Commands.SubTasks;
using BlotzTask.Modules.Tasks.Domain.Entities;
using BlotzTask.Shared.Exceptions;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Tests.Commands;

public class UpdateSubtaskTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly UpdateSubtaskCommandHandler _handler;

    public UpdateSubtaskTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _handler = new UpdateSubtaskCommandHandler(
            _context,
            TestDbContextFactory.CreateLogger<UpdateSubtaskCommandHandler>());
    }

    [Fact]
    public async Task Handle_TaskOwnedByAnotherUser_ThrowsNotFoundAndKeepsSubtask()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        var subtask = await CreateSubtaskAsync(ownerId);

        // Act
        var act = () => _handler.Handle(
            new UpdateSubtaskCommand { Title = "hacked", Order = 1 },
            subtask.ParentTaskId, subtask.Id, otherUserId, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>(
            because: "another user's subtask must look like it does not exist");
        (await GetTitleAsync(subtask.Id)).Should().Be("old name",
            because: "another user must not be able to change the owner's data");
    }

    [Fact]
    public async Task Handle_OwnTask_UpdatesSubtask()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var subtask = await CreateSubtaskAsync(ownerId);

        // Act
        await _handler.Handle(
            new UpdateSubtaskCommand { Title = "new name", Order = 1 },
            subtask.ParentTaskId, subtask.Id, ownerId, CancellationToken.None);

        // Assert
        (await GetTitleAsync(subtask.Id)).Should().Be("new name",
            because: "owners can still edit their own subtasks");
    }

    private async Task<Subtask> CreateSubtaskAsync(Guid userId)
    {
        var start = new DateTimeOffset(2026, 6, 1, 9, 0, 0, TimeSpan.Zero);
        var task = await _seeder.CreateTaskAsync(userId, "Parent task", start, start.AddHours(1));
        var subtask = new Subtask { ParentTaskId = task.Id, Title = "old name", Order = 1 };
        _context.Subtasks.Add(subtask);
        await _context.SaveChangesAsync();
        return subtask;
    }

    private Task<string> GetTitleAsync(int subtaskId) =>
        _context.Subtasks.AsNoTracking()
            .Where(s => s.Id == subtaskId)
            .Select(s => s.Title)
            .SingleAsync();
}
