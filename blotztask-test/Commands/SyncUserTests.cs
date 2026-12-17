using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Referrals.Commands;
using BlotzTask.Modules.Referrals.Services;
using BlotzTask.Modules.Users.Commands;
using BlotzTask.Modules.Users.Enums;
using BlotzTask.Modules.Users.Services;
using BlotzTask.Tests.Fixtures;
using BlotzTask.Tests.Helpers;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Tests.Commands;

public class SyncUserTests : IClassFixture<DatabaseFixture>
{
    private readonly BlotzTaskDbContext _context;
    private readonly SyncUserCommandHandler _handler;

    public SyncUserTests(DatabaseFixture fixture)
    {
        _context = new BlotzTaskDbContext(fixture.Options);
        var ensureReferralCode = new EnsureReferralCodeHandler(
            _context,
            new ReferralCodeGenerator(),
            TestDbContextFactory.CreateLogger<EnsureReferralCodeHandler>());
        _handler = new SyncUserCommandHandler(
            _context,
            ensureReferralCode,
            TestDbContextFactory.CreateLogger<SyncUserCommandHandler>());
    }

    // Each test gets its own Auth0 id, so tests never see each other's users.
    private static string NewAuth0UserId() => $"auth0|test-{Guid.NewGuid()}";

    // Builds the JSON body Auth0 sends after sign-in.
    private static SyncUserCommand BuildCommand(object payload) =>
        new(JsonDocument.Parse(JsonSerializer.Serialize(payload)).RootElement);

    [Fact]
    public async Task Handle_NewUser_CreatesUserFromAuth0Payload()
    {
        // Arrange
        var auth0UserId = NewAuth0UserId();
        var command = BuildCommand(new
        {
            user_id = auth0UserId,
            email = "new.user@example.com",
            name = "New User",
            picture = "https://example.com/avatar.png",
            created_at = "2026-06-01T09:00:00.000Z"
        });
        var beforeSync = DateTime.UtcNow;

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        var saved = await _context.AppUsers.SingleAsync(u => u.Auth0UserId == auth0UserId);
        result.Id.Should().Be(saved.Id,
            because: "the handler should return the id of the user it just created");
        saved.Email.Should().Be("new.user@example.com",
            because: "the email comes from the Auth0 payload");
        saved.DisplayName.Should().Be("New User",
            because: "the display name comes from the Auth0 name field");
        saved.PictureUrl.Should().Be("https://example.com/avatar.png",
            because: "the avatar comes from the Auth0 picture field");
        saved.IsOnboarded.Should().BeFalse(
            because: "a brand-new user hasn't finished onboarding yet");
        saved.LoginAt.Should().BeOnOrAfter(beforeSync,
            because: "the first sign-in counts as a login");
    }

    [Fact]
    public async Task Handle_NewUser_CreatesDefaultSettings()
    {
        // Arrange
        var command = BuildCommand(new
        {
            user_id = NewAuth0UserId(),
            email = "settings.user@example.com",
            created_at = "2026-06-01T09:00:00.000Z"
        });

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        var pomodoro = await _context.PomodoroSetting.SingleAsync(p => p.UserId == result.Id);
        pomodoro.Timing.Should().Be(25,
            because: "new users start with a 25-minute timer");
        pomodoro.Sound.Should().Be("streamWhisper",
            because: "the default sound must match a key in the mobile app");

        var subscription = await _context.UserSubscriptions.SingleAsync(s => s.UserId == result.Id);
        subscription.PlanId.Should().Be(1,
            because: "every new user starts on plan 1");

        var preferenceCount = await _context.UserPreferences.CountAsync(p => p.UserId == result.Id);
        preferenceCount.Should().Be(1,
            because: "a new user gets exactly one language preference");
        var referralCodeCount = await _context.ReferralCodes.CountAsync(r => r.OwnerUserId == result.Id);
        referralCodeCount.Should().Be(1,
            because: "a new user gets their own invite code");
    }

    [Fact]
    public async Task Handle_NewUserWithoutLanguage_DefaultsToEnglish()
    {
        // Arrange
        var command = BuildCommand(new
        {
            user_id = NewAuth0UserId(),
            email = "english.user@example.com",
            created_at = "2026-06-01T09:00:00.000Z"
        });

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        var preference = await _context.UserPreferences.SingleAsync(p => p.UserId == result.Id);
        preference.PreferredLanguage.Should().Be(Language.En,
            because: "users without a language get English");

        var taskTitles = await TaskTitlesOf(result.Id);
        taskTitles.Should().BeEquivalentTo(ExpectedTaskTitles(Language.En),
            because: "users without a language get the English example tasks");
        var noteTexts = await NoteTextsOf(result.Id);
        noteTexts.Should().BeEquivalentTo(ExpectedNoteTexts(Language.En),
            because: "users without a language get the English example notes");
    }

    [Fact]
    public async Task Handle_NewUserWithChineseLanguage_SeedsChineseTasksAndNotes()
    {
        // Arrange
        var command = BuildCommand(new
        {
            user_id = NewAuth0UserId(),
            email = "chinese.user@example.com",
            preferred_language = "zh-CN",
            created_at = "2026-06-01T09:00:00.000Z"
        });

        // Act
        var result = await _handler.Handle(command, CancellationToken.None);

        // Assert
        var preference = await _context.UserPreferences.SingleAsync(p => p.UserId == result.Id);
        preference.PreferredLanguage.Should().Be(Language.Zh,
            because: "a language starting with zh means Chinese");

        var taskTitles = await TaskTitlesOf(result.Id);
        taskTitles.Should().BeEquivalentTo(ExpectedTaskTitles(Language.Zh),
            because: "Chinese users get the Chinese example tasks");
        var noteTexts = await NoteTextsOf(result.Id);
        noteTexts.Should().BeEquivalentTo(ExpectedNoteTexts(Language.Zh),
            because: "Chinese users get the Chinese example notes");
    }

    [Fact]
    public async Task Handle_ReturningUser_OnlyUpdatesLoginAt()
    {
        // Arrange
        var auth0UserId = NewAuth0UserId();
        var command = BuildCommand(new
        {
            user_id = auth0UserId,
            email = "returning.user@example.com",
            created_at = "2026-06-01T09:00:00.000Z"
        });
        var firstSync = await _handler.Handle(command, CancellationToken.None);
        // Move the first login into the past, so a missing update can't hide behind "same time".
        var oldLoginAt = new DateTime(2020, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var firstUser = await _context.AppUsers.SingleAsync(u => u.Id == firstSync.Id);
        firstUser.LoginAt = oldLoginAt;
        await _context.SaveChangesAsync();
        var taskCountAfterFirst = await _context.TaskItems.CountAsync(t => t.UserId == firstSync.Id);
        var noteCountAfterFirst = await _context.Notes.CountAsync(n => n.UserId == firstSync.Id);

        // Act
        var secondSync = await _handler.Handle(command, CancellationToken.None);

        // Assert
        secondSync.Id.Should().Be(firstSync.Id,
            because: "the same Auth0 user must map to the same app user");
        var userCount = await _context.AppUsers.CountAsync(u => u.Auth0UserId == auth0UserId);
        userCount.Should().Be(1,
            because: "a returning user must not be created twice");
        var user = await _context.AppUsers.AsNoTracking().SingleAsync(u => u.Id == firstSync.Id);
        user.LoginAt.Should().BeAfter(oldLoginAt,
            because: "every sign-in updates the last login time");

        (await _context.UserPreferences.CountAsync(p => p.UserId == firstSync.Id)).Should().Be(1,
            because: "a returning user keeps one language preference");
        (await _context.PomodoroSetting.CountAsync(p => p.UserId == firstSync.Id)).Should().Be(1,
            because: "a returning user keeps one Pomodoro setting");
        (await _context.UserSubscriptions.CountAsync(s => s.UserId == firstSync.Id)).Should().Be(1,
            because: "a returning user keeps one subscription");
        (await _context.ReferralCodes.CountAsync(r => r.OwnerUserId == firstSync.Id)).Should().Be(1,
            because: "a returning user keeps one invite code");
        (await _context.TaskItems.CountAsync(t => t.UserId == firstSync.Id)).Should().Be(taskCountAfterFirst,
            because: "the example tasks must not be added again");
        (await _context.Notes.CountAsync(n => n.UserId == firstSync.Id)).Should().Be(noteCountAfterFirst,
            because: "the example notes must not be added again");
    }

    [Fact]
    public async Task Handle_EmailOnlyInUserMetadata_UsesMetadataEmail()
    {
        // Arrange
        var auth0UserId = NewAuth0UserId();
        var command = BuildCommand(new
        {
            user_id = auth0UserId,
            user_metadata = new { user_email = "metadata.user@example.com" },
            created_at = "2026-06-01T09:00:00.000Z"
        });

        // Act
        await _handler.Handle(command, CancellationToken.None);

        // Assert
        var saved = await _context.AppUsers.SingleAsync(u => u.Auth0UserId == auth0UserId);
        saved.Email.Should().Be("metadata.user@example.com",
            because: "when Auth0 has no top-level email, the one in user_metadata is used");
    }

    [Fact]
    public async Task Handle_MissingUserId_ThrowsValidationException()
    {
        // Arrange
        var command = BuildCommand(new
        {
            email = "no.id@example.com",
            created_at = "2026-06-01T09:00:00.000Z"
        });

        // Act
        var act = async () => await _handler.Handle(command, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<ValidationException>(
            because: "a sign-in without user_id can't be linked to anyone");
        var anySaved = await _context.AppUsers.AnyAsync(u => u.Email == "no.id@example.com");
        anySaved.Should().BeFalse(
            because: "nothing is written when the payload is invalid");
    }

    [Fact]
    public async Task Handle_MissingEmailAndPhone_ThrowsValidationException()
    {
        // Arrange
        var auth0UserId = NewAuth0UserId();
        var command = BuildCommand(new
        {
            user_id = auth0UserId,
            created_at = "2026-06-01T09:00:00.000Z"
        });

        // Act
        var act = async () => await _handler.Handle(command, CancellationToken.None);

        // Assert
        await act.Should().ThrowAsync<ValidationException>(
            because: "a user needs an email or a phone number");
        var anySaved = await _context.AppUsers.AnyAsync(u => u.Auth0UserId == auth0UserId);
        anySaved.Should().BeFalse(
            because: "nothing is written when the payload is invalid");
    }

    private Task<List<string>> TaskTitlesOf(Guid userId) =>
        _context.TaskItems.Where(t => t.UserId == userId).Select(t => t.Title).ToListAsync();

    private Task<List<string>> NoteTextsOf(Guid userId) =>
        _context.Notes.Where(n => n.UserId == userId).Select(n => n.Text).ToListAsync();

    private static List<string> ExpectedTaskTitles(Language language) =>
        DefaultOnboardingData.BuildTasks(Guid.Empty, DateTimeOffset.UtcNow, language).Select(t => t.Title).ToList();

    private static List<string> ExpectedNoteTexts(Language language) =>
        DefaultOnboardingData.BuildNotes(Guid.Empty, language).Select(n => n.Text).ToList();
}
