using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Tasks.Commands.SubTasks;
using BlotzTask.Modules.Tasks.Domain.Entities;
using BlotzTask.Shared.Exceptions;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Tests.Commands;

public class AddSubtaskTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly AddSubtaskCommandHandler _handler;

    public AddSubtaskTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _handler = new AddSubtaskCommandHandler(
            _context,
            TestDbContextFactory.CreateLogger<AddSubtaskCommandHandler>());
    }

    [Fact]
    public async Task Handle_TaskOwnedByAnotherUser_ThrowsNotFoundAndAddsNothing()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        var task = await CreateTaskWithSubtaskAsync(ownerId);

        // Act
        var act = () => _handler.Handle(
            new AddSubtaskCommand { ParentTaskId = task.Id, Title = "hacked", Order = 2 }, otherUserId);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>(
            because: "another user's task must look like it does not exist");
        (await GetTitlesAsync(task.Id)).Should().Equal(new[] { "old name" },
            because: "another user must not be able to add to the owner's task");
    }

    [Fact]
    public async Task Handle_OwnTask_AddsSubtask()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var task = await CreateTaskWithSubtaskAsync(ownerId);

        // Act
        await _handler.Handle(
            new AddSubtaskCommand { ParentTaskId = task.Id, Title = "new one", Order = 2 }, ownerId);

        // Assert
        (await GetTitlesAsync(task.Id)).Should().Equal(new[] { "old name", "new one" },
            because: "owners can still add subtasks to their own task");
    }

    private async Task<TaskItem> CreateTaskWithSubtaskAsync(Guid userId)
    {
        var start = new DateTimeOffset(2026, 6, 1, 9, 0, 0, TimeSpan.Zero);
        var task = await _seeder.CreateTaskAsync(userId, "Parent task", start, start.AddHours(1));
        _context.Subtasks.Add(new Subtask { ParentTaskId = task.Id, Title = "old name", Order = 1 });
        await _context.SaveChangesAsync();
        return task;
    }

    private Task<List<string>> GetTitlesAsync(int taskId) =>
        _context.Subtasks.AsNoTracking()
            .Where(s => s.ParentTaskId == taskId)
            .OrderBy(s => s.Order)
            .Select(s => s.Title)
            .ToListAsync();
}
