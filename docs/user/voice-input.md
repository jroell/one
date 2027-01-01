# Voice input

Press the microphone or `mod+shift+d` on web or desktop. **Stop** lets you review the draft. **Send** finishes and submits immediately. Escape discards. Browser recording needs HTTPS or localhost. Use desktop for remote HTTP hosts.

## Choose where audio goes

Open **Settings → Voice → Transcribe with** (**Transcribe on** on mobile).

- **On device**. Mobile defaults to local recognition on iOS 26+ or Android 12+ with compatible Google speech services. Keep Android open. macOS 26+ desktop also offers Apple Speech.
- **Connected environment**. Select the machine and download a model there. The host discards audio after transcription and won't silently switch hosts. M4A needs FFmpeg on the host's `PATH`.
- **Cloud**. Configure a key or [secret](./secrets.md) on the environment. It forwards audio to OpenAI, Grok, OpenRouter or ElevenLabs.

**Clean up transcripts** sends the transcript and surrounding draft to a [text generation model](./text-generation.md), even after local dictation. Leave it off to avoid that extra request.

## Send a recording

Enable **Raw audio** for compatible models. Recordings can upload as soon as attached, skip transcription and remain in sent messages. Other models still dictate. Codex needs a CLI connection for audio. [Antigravity](./providers-antigravity.md#skills-and-attachments) allows 20 MiB per audio file. Audio-capable ACP agents receive up to 10 MiB of WAV per message.

## Troubleshooting

Under **Settings → Voice → Advanced**, use **Test microphone** for local playback, check microphone priority and choose **Models → Use model** after downloading. Add unusual terms to your dictionary. To hide the microphone turn off both transcription and raw audio, or disable **Enable dictation** on mobile.

## Read replies aloud

Every finished reply has a **Read aloud** button next to **Copy**. Press it again, or run **Stop reading aloud** from the command palette, to stop. Voice chat reads with the same voice.

Choose the voice in **Settings → Voice → Reading aloud**:

- **This device** uses the voices built into your browser or operating system. **Best on this device** picks the most natural one it has for the reply's language. Nothing leaves your device.
- **OpenRouter** voices sound much more natural. They use the OpenRouter key saved for transcription on an environment, so save one under **Transcribe with** first. Each reply's text is sent to OpenRouter and the model's provider, which handle it under their own data policies, and OpenRouter bills your account per character. When a cloud voice fails, for example because the account behind the model is out of credits, the device voice reads the rest of the reply and a notice says why.
- **Reading speed** and **Play sample** apply to both.
- **Conqueror voice** is on by default. It reads with this device's voices in a deeper, slower voice: the voice you chose, or the deepest one the device has when you left it on **Best on this device**. Turn it off for the device voice as it normally sounds. It does not change OpenRouter voices.
