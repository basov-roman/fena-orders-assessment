import { useEffect, useState } from 'react';

/**
 * Time left until `deadline`. Uses the server time from the last response to cancel out a wrong
 * client clock. Purely informational: expiry itself is enforced by the backend worker.
 */
export function Countdown({ deadline, serverTime }: { deadline: string; serverTime: string }) {
  const [offsetMs] = useState(() => new Date(serverTime).getTime() - Date.now());
  const [now, setNow] = useState(() => Date.now() + offsetMs);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() + offsetMs), 1000);
    return () => clearInterval(timer);
  }, [offsetMs]);

  const remaining = Math.max(0, new Date(deadline).getTime() - now);
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  const urgent = remaining < 60_000;

  return (
    <span className={urgent ? 'countdown countdown--urgent' : 'countdown'} aria-live="off">
      {remaining === 0 ? 'Payment window closed' : `${minutes}:${String(seconds).padStart(2, '0')}`}
    </span>
  );
}
