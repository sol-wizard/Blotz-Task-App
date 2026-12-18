using System.ComponentModel.DataAnnotations;
using BlotzTask.Modules.Feedback.Commands;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace BlotzTask.Modules.Feedback.Controllers;

[ApiController]
[Route("/api/[controller]")]
[Authorize]
public class FeedbackController(
    SubmitFeedbackCommandHandler submitFeedbackCommandHandler,
    TranscribeFeedbackCommandHandler transcribeFeedbackCommandHandler,
    ILogger<FeedbackController> logger) : ControllerBase
{
    [HttpPost]
    [EnableRateLimiting("feedback")]
    [Consumes("multipart/form-data")]
    public async Task<IActionResult> Submit(
        [FromForm][MaxLength(500)] string text,
        // Older apps send one picture as `image`. Remove after force update to the first app version after 2.0.1 (the first that sends `images`).
        [FromForm] IFormFile? image,
        // Up to SubmitFeedbackCommandHandler.MaxImages pictures, one `images` part each.
        [FromForm] List<IFormFile>? images,
        [FromForm] string? appVersion,
        [FromForm] string? platform,
        [FromForm] string? deviceModel,
        // Sentry event ID of the error the user is reporting. The app gets it from the global query/mutation
        // error handler and sends it only when the feedback was started from an error toast's 「反馈」 button.
        [FromForm][MaxLength(64)] string? errorEventId,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(text) || text.Length > 500)
            return BadRequest("Text is required and must be 500 characters or fewer.");

        if (!HttpContext.Items.TryGetValue("UserId", out var userIdObj) || userIdObj is not Guid userId)
            return Unauthorized();

        // Both fields count toward the limit, so nothing an app sends is dropped without notice.
        List<IFormFile> allImages = [.. image is null ? [] : new[] { image }, .. images ?? []];

        logger.LogInformation("Feedback submission received, imageCount={ImageCount}", allImages.Count);

        await submitFeedbackCommandHandler.Handle(
            new SubmitFeedbackCommand
            {
                Text = text,
                UserId = userId,
                Images = allImages,
                AppVersion = appVersion,
                Platform = platform,
                DeviceModel = deviceModel,
                ErrorEventId = errorEventId
            }, ct);

        return Ok();
    }

    [HttpPost("transcribe")]
    [EnableRateLimiting("feedback-transcribe")]
    [Consumes("multipart/form-data")]
    public async Task<ActionResult<TranscribeFeedbackResponse>> Transcribe(
        [FromForm] IFormFile audio,
        CancellationToken ct)
    {
        return Ok(await transcribeFeedbackCommandHandler.Handle(audio, ct));
    }
}
