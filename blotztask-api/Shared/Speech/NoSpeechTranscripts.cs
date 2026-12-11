namespace BlotzTask.Shared.Speech;

/// <summary>
/// Text Whisper returns for audio with no speech ("Thank you.", "谢谢大家", like-and-subscribe
/// pleas from its subtitle training data). Groq's turbo model gives no_speech_prob = 0 for
/// silence, so the text itself is the only signal.
/// </summary>
public static class NoSpeechTranscripts
{
    // Compared after Normalize().
    private static readonly HashSet<string> ExactPhrases = new(StringComparer.Ordinal)
    {
        "thankyouforwatching",
        "thanksforwatching",
        "谢谢观看",
        "谢谢收看",
        "感谢观看",
        "感谢收看",
    };

    // These can be legitimate replies in a conversation, even though they are suspicious
    // in a task capture. Callers choose whether to keep them.
    private static readonly HashSet<string> ConversationalPhrases = new(StringComparer.Ordinal)
    {
        "thankyou",
        "thanks",
        "thankyousomuch",
        "thankyouverymuch",
        "you",
        "bye",
        "谢谢",
        "谢谢大家",
        "多谢",
    };

    // Wording drifts; match the stable part. Also normalised.
    private static readonly string[] Markers =
    [
        "明镜与点点", // "请不吝点赞 订阅 转发 打赏支持明镜与点点栏目"
        "amaraorg",   // "字幕由 Amara.org 社区提供"
    ];

    private const int SongCreditMaxLength = 12;

    // Whisper hallucinates song-writer credits from music-video intros during silence.
    // Only match short lines so real speech mentioning 作词/作曲 passes through.
    private static readonly string[] SongCreditPrefixes =
    [
        "词曲",
        "作词",
        "作曲",
    ];

    public static bool Matches(string transcript, bool allowConversationalPhrases = false)
    {
        var normalized = Normalize(transcript);

        return normalized.Length == 0
               || (!allowConversationalPhrases && ConversationalPhrases.Contains(normalized))
               || ExactPhrases.Contains(normalized)
               || Markers.Any(normalized.Contains)
               || IsSongCreditLine(normalized);
    }

    private static bool IsSongCreditLine(string normalized) =>
        normalized.Length <= SongCreditMaxLength
        && SongCreditPrefixes.Any(prefix => normalized.StartsWith(prefix, StringComparison.Ordinal));

    // Letters and digits only, lower-cased.
    private static string Normalize(string text) =>
        string.Concat(text.Where(char.IsLetterOrDigit)).ToLowerInvariant();
}
