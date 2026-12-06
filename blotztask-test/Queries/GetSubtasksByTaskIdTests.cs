using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Tasks.Domain.Entities;
using BlotzTask.Modules.Tasks.Queries.SubTasks;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;

namespace BlotzTask.Tests.Queries;

public class GetSubtasksByTaskIdTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly GetSubtasksByTaskIdQueryHandler _handler;

    public GetSubtasksByTaskIdTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _handler = new GetSubtasksByTaskIdQueryHandler(_context);
    }

    [Fact]
    public async Task Handle_TaskOwnedByAnotherUser_ReturnsNull()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        var task = await CreateTaskWithSubtaskAsync(ownerId);

        // Act
        var result = await _handler.Handle(
            new GetSubtasksByTaskIdQuery { TaskId = task.Id, UserId = otherUserId });

        // Assert
        result.Should().BeNull(
            because: "null becomes a 404, so another user's task looks like it does not exist");
    }

    [Fact]
    public async Task Handle_OwnTask_ReturnsSubtasks()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var task = await CreateTaskWithSubtaskAsync(ownerId);

        // Act
        var result = await _handler.Handle(
            new GetSubtasksByTaskIdQuery { TaskId = task.Id, UserId = ownerId });

        // Assert
        result.Should().ContainSingle(because: "owners can still see their own subtasks")
            .Which.Title.Should().Be("old name", because: "that is the seeded subtask");
    }

    private async Task<TaskItem> CreateTaskWithSubtaskAsync(Guid userId)
    {
        var start = new DateTimeOffset(2026, 6, 1, 9, 0, 0, TimeSpan.Zero);
        var task = await _seeder.CreateTaskAsync(userId, "Parent task", start, start.AddHours(1));
        _context.Subtasks.Add(new Subtask { ParentTaskId = task.Id, Title = "old name", Order = 1 });
        await _context.SaveChangesAsync();
        return task;
    }
}
