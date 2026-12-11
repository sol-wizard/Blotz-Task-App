using BlotzTask.Modules.Feedback.Domain;
using BlotzTask.Modules.Users.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace BlotzTask.Infrastructure.Data.Configurations;

public class FeedbackNoticeConfiguration : IEntityTypeConfiguration<FeedbackNotice>
{
    public void Configure(EntityTypeBuilder<FeedbackNotice> builder)
    {
        builder.ToTable("FeedbackNotices");
        builder.HasKey(n => n.Id);
        builder.Property(n => n.FeedbackText).IsRequired().HasMaxLength(FeedbackNotice.FeedbackTextMaxLength);
        builder.Property(n => n.FixedInVersion).IsRequired().HasMaxLength(FeedbackNotice.FixedInVersionMaxLength);
        builder.Property(n => n.FeedbackRecordId).IsRequired().HasMaxLength(FeedbackNotice.FeedbackRecordIdMaxLength);

        // The notice holds the user's own feedback text, so it goes when the account goes.
        builder.HasOne<AppUser>()
            .WithMany()
            .HasForeignKey(n => n.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        // Re-running the same release adds nothing; the same row fixed again in a later version is a new notice.
        builder.HasIndex(n => new { n.UserId, n.FeedbackRecordId, n.FixedInVersion }).IsUnique();
    }
}
