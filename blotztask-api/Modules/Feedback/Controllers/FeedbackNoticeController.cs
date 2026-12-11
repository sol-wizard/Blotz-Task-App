using System.Security.Cryptography;
using System.Text;
using BlotzTask.Modules.Feedback.Commands;
using BlotzTask.Modules.Feedback.Queries;
using BlotzTask.Shared.Controllers;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace BlotzTask.Modules.Feedback.Controllers;

[Route("api/feedback/notices")]
public class FeedbackNoticeController(
    AddFeedbackNoticesCommandHandler addFeedbackNoticesCommandHandler,
    GetUnseenFeedbackNoticesQueryHandler getUnseenFeedbackNoticesQueryHandler,
    MarkFeedbackNoticeSeenCommandHandler markFeedbackNoticeSeenCommandHandler,
    IConfiguration configuration,
    ILogger<FeedbackNoticeController> logger) : AuthorizedControllerBase
{
    // Called by the release workflow, not the app: secret key instead of a user login.
    [HttpPost]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public async Task<ActionResult<AddFeedbackNoticesResult>> Add(
        [FromBody] List<AddFeedbackNoticeItem>? notices,
        [FromHeader(Name = "x-api-key")] string? apiKey,
        CancellationToken ct)
    {
        // No key configured yet → every call is refused, but the API still starts.
        var expected = configuration["ApiKeys:FeedbackNotice"];
        if (string.IsNullOrWhiteSpace(expected) || apiKey is null
            || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(apiKey), Encoding.UTF8.GetBytes(expected)))
        {
            logger.LogWarning("Unauthorized feedback notice call");
            return Unauthorized();
        }

        if (notices is null || notices.Count > AddFeedbackNoticesCommandHandler.MaxBatchSize)
            return BadRequest(
                $"Send a list of at most {AddFeedbackNoticesCommandHandler.MaxBatchSize} notices.");

        return Ok(await addFeedbackNoticesCommandHandler.Handle(notices, ct));
    }

    [HttpGet("unseen")]
    public async Task<List<FeedbackNoticeDto>> GetUnseen(CancellationToken ct)
    {
        return await getUnseenFeedbackNoticesQueryHandler.Handle(UserId, ct);
    }

    [HttpPost("{id:int}/seen")]
    public async Task<IActionResult> MarkSeen(int id, CancellationToken ct)
    {
        return await markFeedbackNoticeSeenCommandHandler.Handle(UserId, id, ct) ? Ok() : NotFound();
    }
}
