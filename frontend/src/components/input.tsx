import { createSignal, JSX, onCleanup, onMount } from "solid-js";
import { useWebSocket } from "../context/webSocketContext";
import { normalizeWord, useDataEntry } from "../context/dataEntriesContext";

const VOTED_MINUTE_KEY = "wotm-voted-minute";
const thisMinute = () => Math.floor(Date.now() / 60_000);

export default function MessageInput() {
  const { ws } = useWebSocket();
  const { addOptimistic } = useDataEntry();
  const [message, setMessage] = createSignal("");
  const [minute, setMinute] = createSignal(thisMinute());
  // The server accepts one word per client per minute; remember it across reloads.
  const [votedMinute, setVotedMinute] = createSignal(
    Number(localStorage.getItem(VOTED_MINUTE_KEY)) || 0
  );
  const hasVoted = () => votedMinute() === minute();
  let inputRef: HTMLInputElement | undefined;

  const minuteTimer = setInterval(() => setMinute(thisMinute()), 1000);
  onCleanup(() => clearInterval(minuteTimer));

  const sendMessage: JSX.EventHandler<HTMLFormElement, SubmitEvent> = (e) => {
    e.preventDefault();
    const socket = ws();
    const word = message();
    if (!socket || hasVoted() || !normalizeWord(word)) return;

    socket.send(word);
    addOptimistic(word);
    setVotedMinute(thisMinute());
    localStorage.setItem(VOTED_MINUTE_KEY, String(thisMinute()));
    setMessage("");
  };

  const focusInput = () => {
    if (inputRef && document.activeElement !== inputRef) {
      inputRef.focus();
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    // Only focus if the pressed key is a letter and input is not already focused
    if (e.key.match(/^[a-zA-Z]$/) && document.activeElement !== inputRef) {
      focusInput();
    }
  };

  onMount(() => {
    focusInput();
    document.addEventListener("keydown", handleKeyDown);
  });

  onCleanup(() => {
    document.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <div class="w-full py-8">
      <form class="flex gap-2 sm:gap-4 px-4 mx-auto" onSubmit={sendMessage}>
        <input
          class="flex-1 rounded px-4 py-2 border-black border-2"
          type="text"
          value={message()}
          onInput={(e) => setMessage(e.target.value)}
          onBeforeInput={(e) => {
            const data = e.data;
            if (data && (!/^[a-zA-Z]*$/.test(data) || message().length >= 45)) {
              e.preventDefault();
            }
          }}
          ref={inputRef}
          disabled={hasVoted()}
          placeholder={
            hasVoted()
              ? "Word sent! Come back next minute..."
              : "Type your favourite word..."
          }
        />

        <button
          class="bg-black text-white px-4 py-2 disabled:opacity-50"
          type="submit"
          disabled={hasVoted() || message().length === 0}
        >
          Send
        </button>
      </form>
    </div>
  );
}
