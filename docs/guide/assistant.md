# The assistant

Career OS works without any assistant. If you connect one, it helps with the parts that involve reading and writing:
putting an imported job ad in shape, comparing an offer with your profile, looking for offers or homes, preparing an
interview, drafting a message. You check, you decide, you send.

- [Choosing an assistant](#choosing-an-assistant)
- [What it can do](#what-it-can-do)
- [What it will not do](#what-it-will-not-do)
- [What it sees, and where your data goes](#what-it-sees-and-where-your-data-goes)
- [Reporting an answer](#reporting-an-answer)
- [Dictation](#dictation)

## Choosing an assistant

Pick one at the last step of the welcome, or any time in **Settings → AI assistant**. One assistant is used at a
time; switching takes effect right away, with nothing to restart. Subscriptions and keys are separate from Career OS
and paid to their provider.

| Assistant | What you need | Good to know |
|---|---|---|
| **Claude, with a subscription** (Pro or Max) | Claude Code, Anthropic's free program | On Windows, **Install Claude Code** opens the Windows installer (`winget`), which shows Anthropic's terms and asks you to agree. **Sign in** then opens Anthropic's sign-in page in your browser. |
| **Claude, with a key** | An API key from Anthropic | Nothing to install. You pay as you use it. |
| **ChatGPT, with a subscription** | Codex, OpenAI's program | On Windows, **Install Codex** works the same way as for Claude Code, then **Sign in**. |
| **ChatGPT, with a key** | An API key from OpenAI | Nothing to install. It does not search the web: it reads the links you give it. |
| **Ollama** | [Ollama](https://ollama.com), installed separately, with a model | Free, and nothing leaves your computer. Slower, and no web search. Career OS never downloads a model for you; choose a model that can use tools, or the chat cannot take actions in Career OS. |
| **Another service** | Its address, key and model | LM Studio, Mistral, Groq, OpenRouter and other services that follow the OpenAI format. Choose a model that can use tools. No web search. |

Keys stay on this computer, in a file next to Career OS's settings. They are never sent to your browser, never put in
backups or exports, and **Disconnect** forgets them.

In the same settings you can choose the language the assistant writes in, how careful the chat should be (faster, or
more careful but using more of your subscription or key), and whether imports are analyzed right away.

## What it can do

| Where | What it does | Needs web search |
|---|---|---|
| To sort | Reads an imported ad, link, email or file, suggests where it goes and fills in the record | No |
| An application | **Detailed analysis** of the offer against your profile; **Analyze the contract** on the Offer tab | No |
| Profile | Fills your profile from your CV | No |
| CV editor | Translates a CV version, tailors it to a job | No |
| The chat | Answers questions about your applications, adds and updates things, prepares an interview, drafts a follow-up or a first message to a landlord | Only to read the web |
| Searches | Looks for offers or homes on the web, in addition to the job APIs | Yes |
| Paperwork | Looks up the procedures of a country on official sites | Yes |

Web search works with **Claude** (subscription or key) and **ChatGPT with a subscription**. With the others, Career OS
says plainly when a task needs it; in the chat they can still read a public page you give them.

When it fills in a record, every value taken from the source comes with the sentence it was found in. Career OS checks
each quote against the original text: a quote that cannot be found is marked as deduced, and you see which values to
check before saving. Unknown stays empty; the assistant is told never to guess.

Analyses are descriptive: matches, gaps, questions to clarify. They never tell you whether to apply.

## What it will not do

- **Send anything for you.** Follow-ups, thank-you notes and messages to landlords are drafts; you send them yourself.
  It never contacts anyone and never pays anything.
- **Change things you did not ask for** without asking first. In the chat, it describes what it is about to do and
  waits for your agreement. It always asks before closing an application (rejected, withdrawn, no reply), archiving,
  deleting or changing many things at once.
- **Reach outside Career OS.** In the chat, it works through Career OS's own tools and its web search: no access to
  your files or to the rest of your computer.

## What it sees, and where your data goes

To answer, the assistant reads what it needs from your Career OS (the page you are on, the application you mention
with `@`, the results of its tools) and sends it, with your message, to the service you chose. That service's own
terms apply. With Ollama, or a service running on your computer, nothing leaves your computer.

Conversations are kept in Career OS (they appear on the home page under **Recent chats**) and are part of your
backups.

> [!WARNING]
> Answers are generated by AI and can be wrong. Check dates, amounts and names against the source before you rely on
> them.

## Reporting an answer

Under each answer, **Report** opens a pre-filled issue on GitHub to describe what was wrong (a wrong, shocking or
inappropriate answer). The conversation is not attached, and the report is public: do not paste personal
information in it.

## Dictation

The microphone in the chat box lets you speak instead of typing. The transcription runs on your computer (Whisper):
the audio never leaves it. The first time, Career OS downloads the speech model once (about 250 MB). Dictation does
not need an assistant to transcribe, only to answer.
