using System.ComponentModel.DataAnnotations;
using BlotzTask.Modules.ChatTaskGenerator.Functions;
using BlotzTask.Modules.ChatTaskGenerator.Dtos;
using BlotzTask.Modules.Tasks.Enums;
using FluentAssertions;

namespace BlotzTask.Tests.Services;

public class TaskGenerationToolsTests
{
    [Fact]
    public async Task Handle_CreateMultipleRecurringActions_CreatesOneDraftPerAction()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var inputs = new[]
        {
            DailyInput("Do laundry", 15),
            DailyInput("Dry clothes", 16),
            DailyInput("Buy dinner", 19)
        };

        // Act
        var result = await tools.CreateRecurringTasks(inputs);

        // Assert
        result.Should().Be("3 recurring task(s) added.",
            because: "every independently completable recurring action needs its own draft");
        tools.RecurringTasks.Select(task => task.Title).Should().Equal(
            ["Do laundry", "Dry clothes", "Buy dinner"],
            because: "the batch tool must preserve every action and its original order");
        tools.RecurringTasks.Should().OnlyContain(task => task.Frequency == RecurrenceFrequency.Daily,
            because: "the shared daily cadence applies to all three actions");

        static RecurringTaskInput DailyInput(string title, int hour) => new()
        {
            Title = title,
            Description = "",
            TimeType = TaskTimeType.RangeTime,
            Label = LabelNameEnum.Life,
            TemplateStartTime = new DateTime(2026, 8, 9, hour, 0, 0),
            TemplateEndTime = new DateTime(2026, 8, 9, hour + 1, 0, 0),
            Frequency = RecurrenceFrequency.Daily
        };
    }

    [Fact]
    public async Task Handle_CreateRecurringBatchWithInvalidItem_AddsNothing()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var streamed = new List<string>();
        tools.OnRecurringTaskStreamed = task =>
        {
            streamed.Add(task.Title);
            return Task.CompletedTask;
        };
        var start = new DateTime(2026, 8, 9, 7, 0, 0);
        var inputs = new[]
        {
            DailyInput("Stretch", null),
            DailyInput("Run", new DateOnly(2026, 8, 8)),
            DailyInput("Read", null)
        };

        // Act
        var act = () => tools.CreateRecurringTasks(inputs);

        // Assert
        await act.Should().ThrowAsync<ValidationException>(
            because: "an end date before the start date is invalid");
        tools.RecurringTasks.Should().BeEmpty(
            because: "a failed batch must add nothing, so a retry does not duplicate earlier items");
        streamed.Should().BeEmpty(
            because: "nothing should reach the client when the batch fails");

        RecurringTaskInput DailyInput(string title, DateOnly? endDate) => new()
        {
            Title = title,
            Description = "",
            TimeType = TaskTimeType.SingleTime,
            Label = LabelNameEnum.Health,
            TemplateStartTime = start,
            TemplateEndTime = start,
            Frequency = RecurrenceFrequency.Daily,
            EndDate = endDate
        };
    }

    [Fact]
    public async Task Handle_UpdateRecurringWeekday_ChangesOnlyDaysOfWeek()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        await tools.CreateRecurringTask(
            "Gym", "Strength session", TaskTimeType.RangeTime, LabelNameEnum.Health,
            new DateTime(2026, 8, 10, 7, 0, 0), new DateTime(2026, 8, 10, 8, 0, 0),
            RecurrenceFrequency.Weekly, 1, [DayOfWeek.Monday], null,
            new DateOnly(2027, 12, 31));
        var original = tools.RecurringTasks.Single();
        var originalId = original.Id;
        var expectedUnchanged = new
        {
            original.Title,
            original.Description,
            original.TimeType,
            original.LabelName,
            original.TemplateStartTime,
            original.TemplateEndTime,
            original.Frequency,
            original.Interval,
            original.DayOfMonth,
            original.StartDate,
            original.EndDate
        };

        // Act
        var result = tools.UpdateRecurringTask("Gym", daysOfWeek: [DayOfWeek.Tuesday]);

        // Assert
        result.Should().Be("Recurring task updated.", because: "the recurring draft exists");
        var updated = tools.RecurringTasks.Single();
        updated.Id.Should().Be(originalId, because: "an update must mutate the existing draft");
        updated.DaysOfWeek.Should().Be((int)WeeklyDayFlags.Tuesday, because: "Tuesday was the only requested change");
        updated.Should().BeEquivalentTo(expectedUnchanged, options => options.ExcludingMissingMembers(),
            because: "partial updates must preserve every omitted field");
    }

    [Fact]
    public async Task Handle_UpdateRecurringWithEmptyWeekdays_PreservesExistingWeekdays()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        await tools.CreateRecurringTask(
            "Gym", "Strength session", TaskTimeType.RangeTime, LabelNameEnum.Health,
            new DateTime(2026, 8, 10, 7, 0, 0), new DateTime(2026, 8, 10, 8, 0, 0),
            RecurrenceFrequency.Weekly, 1,
            [DayOfWeek.Monday, DayOfWeek.Wednesday, DayOfWeek.Friday], null, null);

        // Act
        var result = tools.UpdateRecurringTask("Gym", title: "Fitness", daysOfWeek: []);

        // Assert
        result.Should().Be("Recurring task updated.", because: "the recurring draft exists");
        var updated = tools.RecurringTasks.Single();
        updated.Title.Should().Be("Fitness", because: "the requested title change should still apply");
        updated.DaysOfWeek.Should().Be(
            (int)(WeeklyDayFlags.Monday | WeeklyDayFlags.Wednesday | WeeklyDayFlags.Friday),
            because: "an empty array from the model means weekdays were omitted, not cleared");
    }

    [Fact]
    public async Task Handle_RemoveRecurringTask_PreservesSameTitledOneOffTask()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        await tools.CreateTask("Weekly standup", "One-off", new DateTime(2026, 8, 8, 15, 0, 0),
            new DateTime(2026, 8, 8, 15, 30, 0), LabelNameEnum.Work);
        await tools.CreateRecurringTask(
            "Weekly standup", "Recurring", TaskTimeType.RangeTime, LabelNameEnum.Work,
            new DateTime(2026, 8, 10, 9, 0, 0), new DateTime(2026, 8, 10, 9, 30, 0),
            RecurrenceFrequency.Weekly, 1, [DayOfWeek.Monday], null,
            null);

        // Act
        var result = tools.RemoveRecurringTask("Weekly standup");

        // Assert
        result.Should().Be("Recurring task removed.", because: "the recurring draft matches the title");
        tools.RecurringTasks.Should().BeEmpty(because: "the recurring draft was removed");
        tools.Tasks.Should().ContainSingle(task => task.Title == "Weekly standup",
            because: "recurring removal must never touch the one-off task list");
    }

    [Fact]
    public async Task Handle_UpdateRecurringFrequency_NormalizesEndpointCoupledFields()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        await tools.CreateRecurringTask(
            "Gym", "", TaskTimeType.SingleTime, LabelNameEnum.Health,
            new DateTime(2026, 8, 10, 7, 0, 0), new DateTime(2026, 8, 10, 7, 0, 0),
            RecurrenceFrequency.Weekly, 0, [], null,
            null);

        // Act
        tools.UpdateRecurringTask("Gym", frequency: RecurrenceFrequency.Monthly);

        // Assert
        var updated = tools.RecurringTasks.Single();
        updated.Interval.Should().Be(1, because: "the recurring endpoint rejects intervals below one");
        updated.DaysOfWeek.Should().BeNull(because: "daysOfWeek is valid only for weekly patterns");
        updated.DayOfMonth.Should().Be(10, because: "monthly patterns need a day derived from the template start");
        updated.StartDate.Should().Be(new DateOnly(2026, 8, 10),
            because: "startDate must match the template start date");
    }

    [Fact]
    public async Task Handle_ClearRecurringEndDate_MakesDraftOpenEnded()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        await tools.CreateRecurringTask(
            "Gym", "", TaskTimeType.SingleTime, LabelNameEnum.Health,
            new DateTime(2026, 8, 11, 7, 0, 0), new DateTime(2026, 8, 11, 7, 0, 0),
            RecurrenceFrequency.Weekly, 1, [DayOfWeek.Tuesday], null,
            new DateOnly(2027, 12, 31));

        // Act
        tools.UpdateRecurringTask("Gym", clearEndDate: true);

        // Assert
        tools.RecurringTasks.Single().EndDate.Should().BeNull(
            because: "clearEndDate explicitly distinguishes clearing from leaving the date unchanged");
    }

    [Fact]
    public async Task Handle_UpdateRecurringSingleTimeToRangeTime_ChangesTimeTypeAndEndTime()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var start = new DateTime(2026, 8, 11, 7, 0, 0);
        var end = new DateTime(2026, 8, 11, 8, 0, 0);
        await tools.CreateRecurringTask(
            "Gym", "", TaskTimeType.SingleTime, LabelNameEnum.Health,
            start, start, RecurrenceFrequency.Weekly, 1, [DayOfWeek.Tuesday], null, null);

        // Act
        var result = tools.UpdateRecurringTask(
            "Gym", timeType: TaskTimeType.RangeTime, templateEndTime: end);

        // Assert
        result.Should().Be("Recurring task updated.", because: "the recurring draft exists");
        var updated = tools.RecurringTasks.Single();
        updated.TimeType.Should().Be(TaskTimeType.RangeTime,
            because: "the user changed the task from a moment to a duration");
        updated.TemplateStartTime.Should().Be(start,
            because: "the user did not ask to change the start time");
        updated.TemplateEndTime.Should().Be(end,
            because: "the supplied end time defines the new duration");
    }

    [Fact]
    public async Task Handle_UpdateRecurringWithEndDateBeforeStartDate_RejectsUpdateWithoutChangingDraft()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var start = new DateTime(2026, 8, 11, 7, 0, 0);
        await tools.CreateRecurringTask(
            "Gym", "", TaskTimeType.SingleTime, LabelNameEnum.Health,
            start, start, RecurrenceFrequency.Weekly, 1, [DayOfWeek.Tuesday], null, null);

        // Act
        var act = () => tools.UpdateRecurringTask(
            "Gym", title: "Morning gym", endDate: new DateOnly(2026, 8, 10));

        // Assert
        act.Should().Throw<ValidationException>()
            .WithMessage("EndDate must be later than or equal to StartDate.",
                because: "invalid dates should be reported instead of silently rewritten");
        tools.RecurringTasks.Single().Title.Should().Be("Gym",
            because: "a rejected partial update must not leave other fields changed");
    }

    [Fact]
    public async Task Handle_UpdateTaskByShortId_ChangesThatDraftEvenWhenTitleDiffers()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var created = await tools.CreateTask("看比赛", "", new DateTime(2026, 8, 9, 15, 0, 0),
            new DateTime(2026, 8, 9, 17, 0, 0), LabelNameEnum.Life);
        var originalId = tools.Tasks.Single().Id;

        // Act
        var result = tools.UpdateTask("t1", "看球赛", "", new DateTime(2026, 8, 9, 14, 0, 0),
            new DateTime(2026, 8, 9, 17, 0, 0), LabelNameEnum.Life);

        // Assert
        created.Should().Contain("t1", because: "the model needs the id to correct the draft later");
        result.Should().Be("Task updated.", because: "the id finds the draft whatever title the model writes");
        var updated = tools.Tasks.Single();
        updated.Id.Should().Be(originalId, because: "an update must change the existing draft, not add a new one");
        updated.StartTime.Should().Be(new DateTime(2026, 8, 9, 14, 0, 0), because: "the new time was applied");
    }

    [Fact]
    public async Task Handle_UpdateTaskAfterSwipeDelete_ChangesTheRightDraft()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var start = new DateTime(2026, 8, 9, 10, 0, 0);
        await tools.CreateTasks(["Buy groceries", "Wash car"], ["", ""], [start, start.AddHours(1)],
            [start.AddHours(1), start.AddHours(2)], [LabelNameEnum.Life, LabelNameEnum.Life]);
        tools.RemoveDraftTaskById(tools.Tasks.First().Id);

        // Act
        var updateResult = tools.UpdateTask("t2", "Wash car", "", start.AddHours(3), start.AddHours(4),
            LabelNameEnum.Life);
        var removeResult = tools.RemoveTask("t1");

        // Assert
        updateResult.Should().Be("Task updated.", because: "t2 still points at the car wash after t1 was swiped away");
        tools.Tasks.Single().StartTime.Should().Be(start.AddHours(3), because: "the remaining draft got the new time");
        removeResult.Should().StartWith("Task not found.",
            because: "a swiped-away id is never handed to another draft");
        tools.Tasks.Should().ContainSingle(because: "a missed id must not remove anything");
    }

    [Fact]
    public async Task Handle_DescribeDraftsAfterSwipeDelete_ListsOnlyRemainingDrafts()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var emptyList = tools.DescribeDrafts();
        var start = new DateTime(2026, 8, 9, 10, 0, 0);
        await tools.CreateTasks(["Buy groceries", "Wash car"], ["", ""], [start, start.AddHours(1)],
            [start.AddHours(1), start.AddHours(2)], [LabelNameEnum.Life, LabelNameEnum.Life]);
        await tools.CreateNote("测试A44的新功能");
        tools.RemoveDraftTaskById(tools.Tasks.First().Id);

        // Act
        var drafts = tools.DescribeDrafts();

        // Assert
        emptyList.Should().BeNull(because: "nothing is added to the message when there are no drafts");
        drafts.Should().Be("[Current drafts: t2 \"Wash car\", n1 \"测试A44的新功能\"]",
            because: "the model must see every remaining draft with its id, and none the user swiped away");
    }

    [Fact]
    public async Task Handle_CreateAndUpdateDeadlineTasks_PreservesIsDeadlineFlag()
    {
        // Arrange
        var tools = new TaskGenerationTools();
        var deadline = new DateTime(2026, 8, 9, 15, 0, 0);
        var eod = new DateTime(2026, 8, 9, 23, 59, 0);

        // Act
        await tools.CreateTask("Submit report", "", deadline, deadline, LabelNameEnum.Work, isDeadline: true);
        await tools.CreateTasks(
            ["Finish exam", "Evening reading"],
            ["", ""],
            [deadline, new DateTime(2026, 8, 9, 19, 0, 0)],
            [deadline, new DateTime(2026, 8, 9, 20, 0, 0)],
            [LabelNameEnum.Learning, LabelNameEnum.Learning],
            [true, false]);
        tools.UpdateTask("t1", "Submit report", "", eod, eod, LabelNameEnum.Work, isDeadline: true);

        // Assert
        tools.Tasks.Select(t => (t.Title, t.IsDeadline)).Should().Equal(
            [("Submit report", true), ("Finish exam", true), ("Evening reading", false)],
            because: "single, batch, and update tools must preserve each task's deadline flag");
        tools.Tasks[0].StartTime.Should().Be(eod, because: "UpdateTask updated the deadline time without clearing isDeadline");
    }
}
