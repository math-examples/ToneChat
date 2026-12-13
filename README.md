# ToneChat (声语)

ToneChat is a mobile-first web app that lets nearby phones exchange short text messages using sound. Messages are encoded as FSK tones played through the speaker and decoded from the microphone in real time. No Wi-Fi, mobile data, Bluetooth, server, or account is involved.

## Features

- Send short text messages between phones in the same room, using only sound
- Turn-based, push-to-send transmission with acknowledgments and automatic retries
- Message states: listening, sending, retrying, delivered, failed, with a resend button
- English and Simplified Chinese, detected from the browser language on first visit, with a language toggle
- Soft rose, lavender, and warm-neutral design with rounded cards and bubbles
- Safe-area support, touch-friendly controls, and 16px input text for iPhone Safari
- No frameworks, no external libraries, no remote fonts, no analytics

## Privacy

- Message text and decoded audio stay on the phone and exist only in memory for the current page session
- The microphone is used only for real-time decoding. Audio is never recorded or stored
- Nothing is sent to a server, and no chat content is transmitted over the network
- The only value saved to `localStorage` is `tonechat.lang`, which stores the language choice
- Messages are cleared when you leave the chat or close the page

## Requirements

- iPhone with iOS 15 or later, using Safari (recommended), or Android with Chrome
- Microphone and speaker on both phones
- The app must be served over HTTPS or from `localhost`, because microphone access requires a secure context

## Project structure

```
tonechat/
├── index.html
├── css/
│   ├── style.css
│   └── chat.css
└── js/
    ├── i18n.js       Language detection, dictionary, and toggle
    ├── protocol.js   Frame format, CRC-16/CCITT-FALSE, and tone mapping
    ├── audio.js      Tone playback (Web Audio API) and decoding (getUserMedia)
    └── app.js        UI flow, handshake, acknowledgments, and retries
```

## How it works

### Physical layer

- One symbol every 80 ms
- SYNC tone at 800 Hz, used as the preamble (8 symbols)
- 16 data tones at 1000 + k × 200 Hz (1000 to 4000 Hz), one nibble per symbol
- Decoding uses the Goertzel algorithm over each 80 ms window, with synchronization on the SYNC preamble

### Frame layout

| Field   | Size    | Description                                  |
|---------|---------|----------------------------------------------|
| MAGIC   | 1 byte  | `0x54`                                       |
| TYPE    | 1 byte  | `1` Hello, `2` Data, `3` ACK                 |
| SEQ     | 1 byte  | Alternating 0/1 sequence number              |
| LEN     | 1 byte  | Payload length (0 to 64)                     |
| PAYLOAD | LEN     | UTF-8 text, display name, or empty for ACK   |
| CRC     | 2 bytes | CRC-16/CCITT-FALSE, big-endian               |

### Connection and delivery

- **Connect:** a device sends a Hello frame with its display name. The other device replies with an ACK that includes its own name.
- **Sending:** stop-and-wait with alternating sequence numbers. The sender waits up to 3.5 seconds for an ACK and retries up to three times with a short random delay.
- **Duplicates:** if an ACK is lost, the receiver recognizes the repeated sequence number, acknowledges it again, and does not display the message twice.

## Getting started

1. Serve the folder over HTTPS or from localhost. For example, run `npx http-server -p 8080` from the project folder and open `http://localhost:8080` on a computer for a quick check. For phone testing, use an HTTPS host such as GitHub Pages.
2. Open the app on two phones and enter a display name on each.
3. Tap **Connect** and allow microphone access.
4. Once connected, type a message and tap **Send by sound**. Hold the phones close together with the volume turned up.

## Limitations

- Messages are limited to 64 bytes of UTF-8 text, which takes about 11 seconds to transmit
- Range depends on the speakers, microphones, and background noise. It works best within a few meters in a quiet room
- Only one message is transmitted at a time. If both phones send at once, the retry logic resolves it, but the second message may take longer
- If both phones tap Connect at the same moment, one should wait until the other is listening
- Detection thresholds (`MIN_POWER` and `DOMINANCE` in `js/audio.js`) are starting estimates and may need tuning for your devices
- The decoder uses `ScriptProcessorNode`, which is deprecated but works reliably on iOS Safari. An `AudioWorklet` version is a planned improvement

## Status

This project has not yet been tested on physical devices. Please test with two phones before relying on it.

## Contributing

Issues and pull requests are welcome. Please keep the project free of external dependencies and third-party scripts, and keep all message data in memory only.

## License

Add your license here, for example MIT.