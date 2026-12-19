using System.ComponentModel.DataAnnotations;
using BlotzTask.Extension.Options;
using BlotzTask.Modules.Feedback.Commands;
using BlotzTask.Shared.Lark;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace BlotzTask.Tests.Commands;

public class SubmitFeedbackTests
{
    // Lark is an outside service, so a recording stand-in keeps every case on this machine.
    private sealed class RecordingBitableClient : ILarkBitableClient
    {
        public Dictionary<string, object>? Fields { get; private set; }
        public List<string> UploadedFileNames { get; } = [];

        // Hands back a token per upload, so a test can see each picture reached the row in order.
        public Task<string> UploadImageAsync(Stream imageStream, string fileName, long fileSize, string baseToken,
            CancellationToken ct = default)
        {
            UploadedFileNames.Add(fileName);
            return Task.FromResult($"token-{fileName}");
        }

        public Task CreateRecordAsync(string baseToken, string tableId, Dictionary<string, object> fields,
            CancellationToken ct = default)
        {
            Fields = fields;
            return Task.CompletedTask;
        }
    }

    private sealed class TestHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";
        public string ApplicationName { get; set; } = "BlotzTask.Tests";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    private readonly RecordingBitableClient _bitableClient = new();

    private SubmitFeedbackCommandHandler CreateHandler() => new(
        _bitableClient,
        Options.Create(new LarkOptions()),
        new TestHostEnvironment(),
        NullLogger<SubmitFeedbackCommandHandler>.Instance);

    private static SubmitFeedbackCommand CreateCommand(string? errorEventId) => new()
    {
        Text = "关于这个错误：网络好像断开了",
        UserId = Guid.NewGuid(),
        ErrorEventId = errorEventId
    };

    private static SubmitFeedbackCommand CreateCommandWithImages(params IFormFile[] images) => new()
    {
        Text = "这三个页面都有问题",
        UserId = Guid.NewGuid(),
        Images = images
    };

    private static IFormFile CreateImage(string fileName, string contentType = "image/jpeg")
    {
        var bytes = new byte[] { 0xFF, 0xD8, 0xFF };
        return new FormFile(new MemoryStream(bytes), 0, bytes.Length, "images", fileName)
        {
            Headers = new HeaderDictionary(),
            ContentType = contentType
        };
    }

    [Fact]
    public async Task Handle_WithErrorEventId_WritesItToTheErrorColumn()
    {
        // Arrange
        var handler = CreateHandler();

        // Act
        await handler.Handle(CreateCommand("4f1c2a9be8d34c7f9a0b1c2d3e4f5a6b"));

        // Assert
        _bitableClient.Fields.Should().ContainKey("错误编号")
            .WhoseValue.Should().Be("4f1c2a9be8d34c7f9a0b1c2d3e4f5a6b",
                because: "the team pastes this ID into Sentry to open the exact error");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Handle_WithoutErrorEventId_LeavesTheErrorColumnOut(string? errorEventId)
    {
        // Arrange
        var handler = CreateHandler();

        // Act
        await handler.Handle(CreateCommand(errorEventId));

        // Assert
        _bitableClient.Fields.Should().NotContainKey("错误编号",
            because: "feedback from Settings has no error, and an empty cell would look like a lost ID");
    }

    [Fact]
    public async Task Handle_WithoutImages_LeavesTheImageColumnOut()
    {
        // Arrange
        var handler = CreateHandler();

        // Act
        await handler.Handle(CreateCommandWithImages());

        // Assert
        _bitableClient.UploadedFileNames.Should().BeEmpty(because: "there is nothing to upload");
        _bitableClient.Fields.Should().NotContainKey("图片",
            because: "a text-only feedback should not write an empty attachment cell");
    }

    [Fact]
    public async Task Handle_WithOnlyLegacyImage_WritesItToTheImageColumn()
    {
        // Arrange
        var handler = CreateHandler();
        var images = SubmitFeedbackCommand.MergeImages(CreateImage("a.jpg"), null);

        // Act
        await handler.Handle(CreateCommandWithImages([.. images]));

        // Assert
        _bitableClient.Fields.Should().ContainKey("图片")
            .WhoseValue.Should().BeEquivalentTo(new[] { new { file_token = "token-a.jpg" } },
                because: "older apps send a single picture as `image` and it must still reach the row");
    }

    [Fact]
    public async Task Handle_WithLegacyImagePlusThreeImages_RejectsWithoutUploading()
    {
        // Arrange
        var handler = CreateHandler();
        var images = SubmitFeedbackCommand.MergeImages(
            CreateImage("a.jpg"), [CreateImage("b.jpg"), CreateImage("c.jpg"), CreateImage("d.jpg")]);

        // Act
        var act = () => handler.Handle(CreateCommandWithImages([.. images]));

        // Assert
        await act.Should().ThrowAsync<ValidationException>(
            because: "`image` and `images` count together toward the 3-picture limit");
        _bitableClient.UploadedFileNames.Should().BeEmpty(
            because: "a refused feedback must not leave stray uploads in Lark");
    }

    [Fact]
    public async Task Handle_WithThreeImages_WritesAllOfThemInOrder()
    {
        // Arrange
        var handler = CreateHandler();

        // Act
        await handler.Handle(CreateCommandWithImages(
            CreateImage("a.jpg"), CreateImage("b.jpg"), CreateImage("c.jpg")));

        // Assert
        _bitableClient.Fields.Should().ContainKey("图片")
            .WhoseValue.Should().BeEquivalentTo(
                new[]
                {
                    new { file_token = "token-a.jpg" },
                    new { file_token = "token-b.jpg" },
                    new { file_token = "token-c.jpg" }
                },
                options => options.WithStrictOrdering(),
                because: "the team reads the screenshots in the order the user attached them");
    }

    [Fact]
    public async Task Handle_WithFourImages_RejectsWithoutUploading()
    {
        // Arrange
        var handler = CreateHandler();
        var command = CreateCommandWithImages(
            CreateImage("a.jpg"), CreateImage("b.jpg"), CreateImage("c.jpg"), CreateImage("d.jpg"));

        // Act
        var act = () => handler.Handle(command);

        // Assert
        await act.Should().ThrowAsync<ValidationException>(because: "a feedback holds at most 3 pictures");
        _bitableClient.UploadedFileNames.Should().BeEmpty(
            because: "a refused feedback must not leave stray uploads in Lark");
        _bitableClient.Fields.Should().BeNull(because: "no row is written for a refused feedback");
    }

    [Fact]
    public async Task Handle_WithOneUnsupportedImage_RejectsWithoutUploadingAny()
    {
        // Arrange
        var handler = CreateHandler();
        var command = CreateCommandWithImages(
            CreateImage("a.jpg"), CreateImage("b.pdf", "application/pdf"), CreateImage("c.jpg"));

        // Act
        var act = () => handler.Handle(command);

        // Assert
        await act.Should().ThrowAsync<ArgumentException>(because: "every picture must pass the same type check");
        _bitableClient.UploadedFileNames.Should().BeEmpty(
            because: "all pictures are checked before the first upload, so none is left behind in Lark");
    }
}
