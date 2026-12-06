namespace BlotzTask.Modules.Feedback.Domain;

/// <summary>
/// Tells one user that a piece of feedback they sent was fixed in a given app version.
/// The app shows it once its own version is at least <see cref="FixedInVersion"/>.
/// </summary>
public class FeedbackNotice
{
    public const int FeedbackTextMaxLength = 40;
    public const int FixedInVersionMaxLength = 32;
    public const int FeedbackRecordIdMaxLength = 64;

    public int Id { get; set; }
    public Guid UserId { get; set; }

    // The start of the user's own feedback, so they recognise which one was fixed.
    public required string FeedbackText { get; set; }
    public required string FixedInVersion { get; set; }

    // Row id in the Lark feedback table.
    public required string FeedbackRecordId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? SeenAt { get; set; }
}
