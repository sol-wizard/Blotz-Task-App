using System.ComponentModel;
using System.Text.Json.Serialization;

namespace BlotzTask.Modules.ChatTaskGenerator.Dtos;

/// <summary>
///     Represents a single extracted task from user input.
/// </summary>
public class ExtractedTask
{
    public Guid Id { get; set; }

    [JsonPropertyName("title")]
    [Description("A short, descriptive name for the task")]
    public string Title { get; set; } = string.Empty;

    [JsonPropertyName("description")]
    [Description(
        "A detailed description of the task. Leave empty if no clear description is provided or implied by the user.")]
    public string Description { get; set; } = "";

    [JsonPropertyName("start_time")]
    [Description(
        "The start time for the task as a local time in the format yyyy-MM-ddTHH:mm:ss. Do not include any timezone offset or Z suffix. For single-time tasks, this should equal end_time.")]
    public DateTime StartTime { get; set; }

    [JsonPropertyName("end_time")]
    [Description(
        "The end time for the task as a local time in the format yyyy-MM-ddTHH:mm:ss. Do not include any timezone offset or Z suffix. For single-time tasks, this should equal start_time. For range tasks, this must be greater than start_time.")]
    public DateTime EndTime { get; set; }

    [JsonPropertyName("task_label")]
    [Description("The label for the task.")]
    public LabelNameEnum LabelName { get; set; }

    [JsonPropertyName("is_deadline")]
    [Description(
        "True when the user states a deadline ('by / before / no later than X', 'X前 / X之前', or 截止任务). False for normal scheduled tasks.")]
    public bool IsDeadline { get; set; }
}

[JsonConverter(typeof(JsonStringEnumConverter))]
public enum LabelNameEnum
{
    Work,
    Life,
    Learning,
    Health
}