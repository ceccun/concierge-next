# Concierge

Video calls with someone taking notes. Concierge listens to the call, posts a running timeline of what's happening, explains words people might not know, and writes the notes and a follow-up email when it's over.

Built with Next.js, on [DroidHub Cloud](https://droidhub.cloud) for the calls and [OpenRouter](https://openrouter.ai) for the AI (Whisper for speech, DeepSeek V4.1 Flash for everything written).

## Run it

You need Node 24 or later.

```sh
npm install
npm run dev
```

Then open http://localhost:3000. Keys go in `.env.local`, which git ignores:

| Name | Needed | What for |
| --- | --- | --- |
| `DROIDHUB_API_KEY` | yes | Rooms and people joining them. It needs `rooms:read`, `rooms:write`, `rooms:connect`, `keys:read` and `keys:write`, and nothing else. |
| `OPENROUTER_API_KEY` | for the AI | Without it calls still work, and the AI features are hidden. |
| `CONCIERGE_CHAT_MODEL` | no | Defaults to `deepseek/deepseek-v4.1-flash`. |
| `CONCIERGE_SPEECH_MODEL` | no | Defaults to `openai/whisper-large-v3`. |
| `CONCIERGE_DB` | no | Where calls are stored. Defaults to `data/concierge.db`. |

For production: `npm run build`, then `npm start`.

| Command | What it does |
| --- | --- |
| `npm run dev` | The site and the notetaker, both reloading as you edit |
| `npm start` | The built site and the notetaker |
| `npm run notetaker` | Only the notetaker |
| `npm run typecheck`, `npm run lint` | Checks |

## How it works

There are two processes, and they share one SQLite file.

- **The site** (`src/`) makes the call, decides who gets in, and hands each person a DroidHub key that only works for that call. Browsers never see your API keys. Sound and video go through DroidHub, not through this server.
- **The notetaker** (`worker/`) joins each live call as a hidden participant and hears each person separately, so it always knows who said what. Each sentence goes to Whisper, then to captions. DeepSeek reads along and posts cards and notes. When the call ends it writes the recap. It also ends calls everyone has left, after a minute.

It can be restarted during a call and will rejoin.

| Where | What |
| --- | --- |
| `src/components/CallView.tsx`, `Stage.tsx` | The call screen, on computers and phones |
| `src/components/Timeline.tsx` | The What's happening cards |
| `src/lib/client/call.ts` | The browser's side of a call |
| `src/lib/server/droidhub.ts` | Rooms, keys and live messages |
| `src/lib/server/prompts.ts` | What the AI is asked for |
| `worker/notetaker.ts`, `speech.ts` | Listening to a call |

## Hosting it

- It needs a server that stays on, with a disk that's kept. The notetaker stays connected for the length of a call and the data is one file, so serverless hosts won't work as it is.
- It has to be served over https. Browsers don't allow cameras or microphones without it, except on localhost.
- **There's no sign-in.** Anyone who can open the site can start a call, and calls use your DroidHub and OpenRouter credit. Put a login in front before making it public.

## Good to know

- A call can have 8 cameras and shared screens at once. More people can join with sound only.
- Speech is transcribed in the language of the host's browser.
- Audio and video aren't recorded. Transcripts, cards, notes and chat are kept in the database until you delete them.
- A recap can only be opened on a device that was in the call.
