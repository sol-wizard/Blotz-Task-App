using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Tasks.Domain.Entities;
using BlotzTask.Shared.Exceptions;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Tests.Commands;

public class ReplaceSubtasksTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly ReplaceSubtasksCommandHandler _handler;

    public ReplaceSubtasksTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _handler = new ReplaceSubtasksCommandHandler(_context);
    }

    [Fact]
    public async Task Handle_TaskOwnedByAnotherUser_ThrowsNotFoundAndKeepsSubtasks()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        var task = await CreateTaskWithSubtaskAsync(ownerId);

        // Act
        var act = () => _handler.Handle(CreateCommand(task.Id, "hacked"), otherUserId);

        // Assert
        await act.Should().ThrowAsync<NotFoundException>(
            because: "another user's task must look like it does not exist");
        (await GetTitlesAsync(task.Id)).Should().Equal(new[] { "old name" },
            because: "another user must not be able to replace the owner's subtasks");
    }

    [Fact]
    public async Task Handle_OwnTask_ReplacesSubtasks()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var task = await CreateTaskWithSubtaskAsync(ownerId);

        // Act
        await _handler.Handle(CreateCommand(task.Id, "new name"), ownerId);

        // Assert
        (await GetTitlesAsync(task.Id)).Should().Equal(new[] { "new name" },
            because: "AI breakdown still replaces the owner's subtasks");
    }

    private static ReplaceSubtasksCommand CreateCommand(int taskId, string title) => new()
    {
        TaskId = taskId,
        Subtasks = [new SubtaskDto { Title = title, Duration = "PT5M", Order = 1 }]
    };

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
