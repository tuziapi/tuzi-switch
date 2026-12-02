import { useEffect, useState } from "react";

/** Keep timer ticks out of the workbench, model routing and prompt editors. */
export function EcommerceElapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  return <>{Math.max(0, Math.floor((now - startedAt) / 1000))} 秒</>;
}
