using BlotzTask.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace BlotzTask.Modules.Feedback.Commands;

public class MarkFeedbackNoticeSeenCommandHandler(BlotzTaskDbContext db)
{
    /// <summary>
    /// Marks the user's own notice as seen. Returns false when it doesn't exist or belongs to someone
    /// else, so the caller answers 404 either way and never reveals another user's notice.
    /// Already seen → true, and the first seen time is kept.
    /// </summary>
    public async Task<bool> Handle(Guid userId, int noticeId, CancellationToken ct = default)
    {
        var notice = await db.FeedbackNotices
            .SingleOrDefaultAsync(n => n.Id == noticeId && n.UserId == userId, ct);
        if (notice is null)
            return false;

        if (notice.SeenAt is null)
        {
            notice.SeenAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
        }

        return true;
    }
}
