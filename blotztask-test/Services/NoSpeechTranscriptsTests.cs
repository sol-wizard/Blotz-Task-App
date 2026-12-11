using BlotzTask.Shared.Speech;
using FluentAssertions;

namespace BlotzTask.Tests.Services;

public class NoSpeechTranscriptsTests
{
    [Theory]
    [InlineData("词曲 李宗盛")]
    [InlineData("词曲：李宗盛")]
    [InlineData("作词：林夕 作曲：陈小霞")]
    [InlineData("作曲：陈小霞")]
    public void Matches_ShortSongCreditLine_ReturnsTrue(string transcript)
    {
        // Arrange & Act
        var result = NoSpeechTranscripts.Matches(transcript);

        // Assert
        result.Should().BeTrue(
            because: "short song-credit lines are Whisper hallucinations on silence");
    }

    [Fact]
    public void Matches_SongCreditLineInConversation_ReturnsTrue()
    {
        // Arrange
        const string transcript = "词曲：李宗盛";

        // Act
        var result = NoSpeechTranscripts.Matches(transcript, allowConversationalPhrases: true);

        // Assert
        result.Should().BeTrue(
            because: "song credits are not legitimate conversational replies");
    }

    [Theory]
    [InlineData("作词作曲都是他自己写的那首歌我很喜欢")]
    [InlineData("我最喜欢李宗盛作词作曲的歌")]
    public void Matches_LongerOrNonPrefixedSpeechMentioningSongCredits_ReturnsFalse(string transcript)
    {
        // Arrange & Act
        var result = NoSpeechTranscripts.Matches(transcript);

        // Assert
        result.Should().BeFalse(
            because: "real speech mentioning 作词 or 作曲 must pass through");
    }

    [Theory]
    [InlineData("词曲一二三四五六七八九十", true)]
    [InlineData("词曲一二三四五六七八九十一", false)]
    public void Matches_SongCreditLengthBoundary_MatchesUpTo12NormalizedChars(string transcript, bool expected)
    {
        // Arrange & Act
        var result = NoSpeechTranscripts.Matches(transcript);

        // Assert
        result.Should().Be(expected,
            because: "song-credit matching is capped at 12 normalized characters");
    }

    [Theory]
    [InlineData("Thank you.", false, true)]
    [InlineData("谢谢大家", false, true)]
    [InlineData("Thank you.", true, false)]
    [InlineData("谢谢大家", true, false)]
    [InlineData("Thank you for watching!", true, true)]
    [InlineData("请不吝点赞 订阅 转发 打赏支持明镜与点点栏目", false, true)]
    [InlineData("...", false, true)]
    [InlineData("明天下午三点买牛奶", false, false)]
    public void Matches_ExistingPhrasesAndNormalSpeech_BehavesAsExpected(
        string transcript,
        bool allowConversationalPhrases,
        bool expected)
    {
        // Arrange & Act
        var result = NoSpeechTranscripts.Matches(transcript, allowConversationalPhrases);

        // Assert
        result.Should().Be(expected,
            because: "existing hallucination rules and normal speech detection must remain intact");
    }
}
