using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Feedback.Commands;
using BlotzTask.Modules.Feedback.Controllers;
using BlotzTask.Modules.Feedback.Queries;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace BlotzTask.Tests.Commands;

public class FeedbackNoticeTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly DataSeeder _seeder;
    private readonly AddFeedbackNoticesCommandHandler _add;
    private readonly GetUnseenFeedbackNoticesQueryHandler _getUnseen;
    private readonly MarkFeedbackNoticeSeenCommandHandler _markSeen;

    public FeedbackNoticeTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        _seeder = new DataSeeder(_context);
        _add = new AddFeedbackNoticesCommandHandler(_context,
            TestDbContextFactory.CreateLogger<AddFeedbackNoticesCommandHandler>());
        _getUnseen = new GetUnseenFeedbackNoticesQueryHandler(_context);
        _markSeen = new MarkFeedbackNoticeSeenCommandHandler(_context);
    }

    private static AddFeedbackNoticeItem Item(Guid userId, string recordId = "rec-1", string version = "2.4.0",
        string text = "the calendar crashes") =>
        new() { UserId = userId, FeedbackRecordId = recordId, FixedInVersion = version, FeedbackText = text };

    [Fact]
    public async Task Handle_SameBatchTwice_SecondCallAddsNothing()
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        var batch = new[] { Item(userId) };

        // Act
        var first = await _add.Handle(batch);
        var second = await _add.Handle(batch);

        // Assert
        first.Added.Should().Be(1, because: "a new notice is saved");
        second.Added.Should().Be(0, because: "re-running the same release must not make duplicates");
        second.Skipped.Should().Be(1, because: "the existing notice is skipped, not an error");
        (await _context.FeedbackNotices.CountAsync(n => n.UserId == userId))
            .Should().Be(1, because: "only one row exists for this user, row and version");
    }

    [Fact]
    public async Task Handle_SameRowNewVersion_IsAdded()
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        await _add.Handle(new[] { Item(userId, version: "2.4.0") });

        // Act
        var result = await _add.Handle(new[] { Item(userId, version: "2.5.0") });

        // Assert
        result.Added.Should().Be(1, because: "a row reopened and fixed again in a later version is a new notice");
    }

    [Fact]
    public async Task Handle_SameRowDifferentCase_CountsAsDuplicateInsteadOfFailing()
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        await _add.Handle(new[] { Item(userId, recordId: "recAb") });

        // Act
        var result = await _add.Handle(new[] { Item(userId, recordId: "RECab"), Item(userId, recordId: "recab") });

        // Assert
        result.Added.Should().Be(0, because: "the database's unique index ignores case, so the check must too");
        result.Skipped.Should().Be(2, because: "both rows match the saved notice");
    }

    [Fact]
    public async Task Handle_UnknownUserAndRepeatsInBatch_SkipsThemAndSavesTheRest()
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        var batch = new[]
        {
            Item(userId, recordId: "rec-a"),
            Item(userId, recordId: "rec-a"),
            Item(Guid.NewGuid(), recordId: "rec-b"),
            Item(userId, recordId: "rec-c", text: " "),
            Item(userId, recordId: "rec-d", version: "next")
        };

        // Act
        var result = await _add.Handle(batch);

        // Assert
        result.Added.Should().Be(1, because: "one bad or repeated row must not block the rest of the release");
        result.Skipped.Should().Be(4,
            because: "the repeat, the unknown user, the empty text and the version the app can't compare are skipped");
    }

    [Fact]
    public async Task Handle_LongText_IsCutWithoutSplittingCharacters()
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        var text = new string('日', 39) + "😀😀";

        // Act
        await _add.Handle(new[] { Item(userId, text: text) });

        // Assert
        var saved = await _context.FeedbackNotices.SingleAsync(n => n.UserId == userId);
        saved.FeedbackText.Should().Be(new string('日', 39),
            because: "the emoji does not fit in the 40-unit limit and is dropped whole, not cut in half");
    }

    [Fact]
    public async Task Handle_MarkSeen_NoticeNoLongerReturned()
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        await _add.Handle(new[] { Item(userId, recordId: "rec-1"), Item(userId, recordId: "rec-2"), Item(otherUserId) });
        var unseen = await _getUnseen.Handle(userId);

        // Act
        var marked = await _markSeen.Handle(userId, unseen[0].Id);
        var markedAgain = await _markSeen.Handle(userId, unseen[0].Id);
        var after = await _getUnseen.Handle(userId);

        // Assert
        unseen.Should().HaveCount(2, because: "only the caller's own unseen notices are returned");
        unseen.Should().OnlyContain(n => n.FixedInVersion == "2.4.0", because: "the app needs the version to decide when to show it");
        marked.Should().BeTrue(because: "the owner can mark their notice seen");
        markedAgain.Should().BeTrue(because: "marking an already seen notice is still a success");
        after.Should().ContainSingle(because: "a seen notice no longer comes back")
            .Which.Id.Should().Be(unseen[1].Id);
    }

    [Fact]
    public async Task Handle_MarkSeenOtherUsersNotice_ReturnsFalseAndLeavesItUnseen()
    {
        // Arrange
        var ownerId = await _seeder.CreateUserAsync();
        var otherUserId = await _seeder.CreateUserAsync();
        await _add.Handle(new[] { Item(ownerId) });
        var notice = (await _getUnseen.Handle(ownerId)).Single();

        // Act
        var result = await _markSeen.Handle(otherUserId, notice.Id);

        // Assert
        result.Should().BeFalse(because: "user A must not mark user B's notice; the controller answers 404");
        (await _getUnseen.Handle(ownerId)).Should().ContainSingle(because: "the owner's notice is still unseen");
    }

    [Theory]
    [InlineData("right-key", null)]
    [InlineData("right-key", "wrong-key")]
    [InlineData(null, "any-key")]
    public async Task Add_MissingOrWrongKey_Returns401AndSavesNothing(string? configuredKey, string? sentKey)
    {
        // Arrange
        var userId = await _seeder.CreateUserAsync();
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["ApiKeys:FeedbackNotice"] = configuredKey })
            .Build();
        var controller = new FeedbackNoticeController(_add, _getUnseen, _markSeen, configuration,
            TestDbContextFactory.CreateLogger<FeedbackNoticeController>());

        // Act
        var result = await controller.Add(new List<AddFeedbackNoticeItem> { Item(userId) }, sentKey, CancellationToken.None);

        // Assert
        result.Result.Should().BeOfType<UnauthorizedResult>(
            because: "only the release workflow with the configured key may add notices; no key configured refuses all");
        (await _context.FeedbackNotices.AnyAsync(n => n.UserId == userId))
            .Should().BeFalse(because: "a refused call must not save anything");
    }
}
