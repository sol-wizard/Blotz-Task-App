using BlotzTask.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Modules.Feedback.Queries;

public class FeedbackNoticeDto
{
    public int Id { get; init; }
    public required string FeedbackText { get; init; }

    // The app shows the notice once its own version is at least this one.
    public required string FixedInVersion { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
}

public class GetUnseenFeedbackNoticesQueryHandler(BlotzTaskDbContext db)
{
    public async Task<List<FeedbackNoticeDto>> Handle(Guid userId, CancellationToken ct = default)
    {
        return await db.FeedbackNotices
            .AsNoTracking()
            .Where(n => n.UserId == userId && n.SeenAt == null)
            .OrderBy(n => n.CreatedAt)
            .ThenBy(n => n.Id)
            .Select(n => new FeedbackNoticeDto
            {
                Id = n.Id,
                FeedbackText = n.FeedbackText,
                FixedInVersion = n.FixedInVersion,
                // Stored as UTC; say so in the JSON ("Z") so the app doesn't read it as local time.
                CreatedAt = new DateTimeOffset(n.CreatedAt, TimeSpan.Zero)
            })
            .ToListAsync(ct);
    }
}
