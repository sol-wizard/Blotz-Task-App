using System.Globalization;
using System.Text.RegularExpressions;
using BlotzTask.Infrastructure.Data;
using BlotzTask.Modules.Feedback.Domain;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Modules.Feedback.Commands;

public class AddFeedbackNoticeItem
{
    public Guid UserId { get; init; }
    public string? FeedbackText { get; init; }
    public string? FixedInVersion { get; init; }
    public string? FeedbackRecordId { get; init; }
}

public class AddFeedbackNoticesResult
{
    public int Added { get; init; }

    // Already saved, repeated in the batch, unknown user, or missing / too long / badly formed fields.
    public int Skipped { get; init; }
}

/// <summary>
/// Called by the release workflow: one notice per user per fixed feedback row and version.
/// Bad or repeated rows are skipped, never fail the batch, so re-running a release is safe.
/// </summary>
public class AddFeedbackNoticesCommandHandler(
    BlotzTaskDbContext db,
    ILogger<AddFeedbackNoticesCommandHandler> logger)
{
    public const int MaxBatchSize = 1000;
    private const int MaxAttempts = 3;

    // App versions are numbers and dots ("2.4.0"), so the app can compare them with its own.
    private static readonly Regex VersionFormat = new(@"^\d+(\.\d+){0,3}$", RegexOptions.Compiled);

    public async Task<AddFeedbackNoticesResult> Handle(IReadOnlyList<AddFeedbackNoticeItem> items,
        CancellationToken ct = default)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await AddAsync(items, ct);
            }
            catch (DbUpdateException ex) when (attempt < MaxAttempts && IsRaceWithAnotherWrite(ex))
            {
                // Between our checks and our save, another run saved the same notice or a user deleted
                // their account. Check again: this time those rows are skipped.
                logger.LogInformation("Feedback notices raced another write, retrying (attempt {Attempt})", attempt);
                db.ChangeTracker.Clear();
            }
        }
    }

    private async Task<AddFeedbackNoticesResult> AddAsync(IReadOnlyList<AddFeedbackNoticeItem> items,
        CancellationToken ct)
    {
        // Keys are compared without case, like the database's unique index, so "V2.4.0" and "v2.4.0"
        // count as the same notice here too instead of failing the save.
        var valid = new Dictionary<(Guid, string, string), FeedbackNotice>();
        var invalid = 0;
        foreach (var item in items)
        {
            var recordId = item.FeedbackRecordId?.Trim();
            var version = item.FixedInVersion?.Trim();
            var text = Shorten(item.FeedbackText?.Trim() ?? "");
            if (item.UserId == Guid.Empty
                || string.IsNullOrEmpty(recordId) || recordId.Length > FeedbackNotice.FeedbackRecordIdMaxLength
                || string.IsNullOrEmpty(version) || version.Length > FeedbackNotice.FixedInVersionMaxLength
                || !VersionFormat.IsMatch(version)
                || string.IsNullOrWhiteSpace(text))
            {
                invalid++;
                continue;
            }

            // First one wins when the batch repeats a row.
            valid.TryAdd(Key(item.UserId, recordId, version), new FeedbackNotice
            {
                UserId = item.UserId,
                FeedbackText = text,
                FixedInVersion = version,
                FeedbackRecordId = recordId
            });
        }

        var userIds = valid.Values.Select(n => n.UserId).Distinct().ToList();
        var recordIds = valid.Values.Select(n => n.FeedbackRecordId).Distinct().ToList();
        var knownUsers = (await db.AppUsers
                .Where(u => userIds.Contains(u.Id))
                .Select(u => u.Id)
                .ToListAsync(ct))
            .ToHashSet();

        var existing = (await db.FeedbackNotices
                .Where(n => userIds.Contains(n.UserId) && recordIds.Contains(n.FeedbackRecordId))
                .Select(n => new { n.UserId, n.FeedbackRecordId, n.FixedInVersion })
                .ToListAsync(ct))
            .Select(n => Key(n.UserId, n.FeedbackRecordId, n.FixedInVersion))
            .ToHashSet();

        var now = DateTime.UtcNow;
        var unknownUser = 0;
        var added = 0;
        foreach (var (key, notice) in valid)
        {
            if (!knownUsers.Contains(notice.UserId))
            {
                unknownUser++;
                continue;
            }

            if (existing.Contains(key))
                continue;

            notice.CreatedAt = now;
            db.FeedbackNotices.Add(notice);
            added++;
        }

        await db.SaveChangesAsync(ct);

        var skipped = items.Count - added;
        logger.LogInformation(
            "Feedback notices: {Added} added, {Skipped} skipped ({Invalid} invalid, {UnknownUser} unknown user)",
            added, skipped, invalid, unknownUser);

        return new AddFeedbackNoticesResult { Added = added, Skipped = skipped };
    }

    // Keep whole visible characters up to the column limit (UTF-16 units), so Chinese and emoji
    // are never split in half.
    private static string Shorten(string text)
    {
        if (text.Length <= FeedbackNotice.FeedbackTextMaxLength)
            return text;

        var length = 0;
        var elements = StringInfo.GetTextElementEnumerator(text);
        while (elements.MoveNext())
        {
            var next = elements.GetTextElement().Length;
            if (length + next > FeedbackNotice.FeedbackTextMaxLength)
                break;
            length += next;
        }

        return text[..length];
    }

    private static (Guid, string, string) Key(Guid userId, string recordId, string version) =>
        (userId, recordId.ToUpperInvariant(), version.ToUpperInvariant());

    // 2601 / 2627: duplicate in the unique index. 547: the user was deleted (foreign key).
    private static bool IsRaceWithAnotherWrite(DbUpdateException ex) =>
        ex.InnerException is SqlException { Number: 2601 or 2627 or 547 };
}
