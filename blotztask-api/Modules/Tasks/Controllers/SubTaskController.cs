using BlotzTask.Modules.Tasks.Commands.SubTasks;
using BlotzTask.Modules.Tasks.Queries.SubTasks;
using BlotzTask.Shared.Controllers;
using Microsoft.AspNetCore.Mvc;

namespace BlotzTask.Modules.Tasks.Controllers;

[Route("api/[controller]")]
public class SubTaskController(
    GetSubtasksByTaskIdQueryHandler getSubtaskByTaskIdQueryHandler,
    AddSubtaskCommandHandler addSubtaskCommandHandler,
    UpdateSubtaskCommandHandler updateSubtaskCommandHandler,
    UpdateSubtaskStatusCommandHandler updateSubtaskStatusCommandHandler,
    ReplaceSubtasksCommandHandler replaceSubtasksCommandHandler,
    DeleteSubtaskCommandHandler deleteSubtaskCommandHandler) : AuthorizedControllerBase
{
    [HttpGet("tasks/{id}")]
    public async Task<IActionResult> GetSubtasksById(int id, CancellationToken ct)
    {
        var query = new GetSubtasksByTaskIdQuery { TaskId = id, UserId = UserId };
        var subtasks = await getSubtaskByTaskIdQueryHandler.Handle(query, ct);
        if (subtasks == null)
            return NotFound("Task not found");
        return Ok(subtasks);
    }

    [HttpPut("tasks/{taskId}/subtasks/{subtaskId}")]
    public async Task<IActionResult> UpdateSubtask(
        int taskId,
        int subtaskId,
        [FromBody] UpdateSubtaskCommand command,
        CancellationToken ct)
    {
        var message = await updateSubtaskCommandHandler.Handle(command, taskId, subtaskId, UserId, ct);
        return Ok(new { message });
    }

    [HttpPut("subtask-completion-status/{id}")]
    public async Task<IActionResult> UpdateSubtaskStatus(int id, CancellationToken ct)
    {
        var userId = UserId;

        var message = await updateSubtaskStatusCommandHandler.Handle(
            new UpdateSubtaskStatusCommand { SubtaskId = id, UserId = userId }, ct);
        return Ok(message);
    }

    [HttpPost]
    public async Task<IActionResult> AddSubtask(
        [FromBody] AddSubtaskCommand command,
        CancellationToken ct)
    {
        var subtaskId = await addSubtaskCommandHandler.Handle(command, UserId, ct);
        return Ok(subtaskId);
    }

    // Only apps older than 1.3.0 call this. Remove after force update to 1.3.0.
    [HttpPost("tasks/{taskId}/replaceSubtasks")]
    public async Task<IActionResult> ReplaceSubtasks(
        int taskId,
        [FromBody] ReplaceSubtasksCommand command,
        CancellationToken ct)
    {
        if (taskId != command.TaskId)
        {
            return BadRequest("TaskId in route does not match request body.");
        }
        var message = await replaceSubtasksCommandHandler.Handle(command, UserId, ct);
        return Ok(message);
    }

    [HttpDelete("subtasks/{subtaskId}")]
    public async Task<IActionResult> DeleteSubtask(int subtaskId, CancellationToken ct)
    {
        var userId = UserId;

        var command = new DeleteSubtaskCommand { SubtaskId = subtaskId, UserId = userId };
        var result = await deleteSubtaskCommandHandler.Handle(command, ct);
        return Ok(result);
    }

}