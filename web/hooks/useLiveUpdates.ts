import { useEffect, useState, useEffectEvent } from 'react';

export function useLiveUpdates(load: (includeHistory?: boolean) => Promise<void>) {
  const [live, setLive] = useState(false);
  const refresh = useEffectEvent(load);
  useEffect(() => {
    let lastHistoryRefresh = 0;
    function update(includeHistory: boolean) {
      if (includeHistory) lastHistoryRefresh = Date.now();
      void refresh(includeHistory);
    }
    update(true);
    const stream = new EventSource('/api/events');
    let disconnected = false;
    stream.onopen = () => {
      setLive(true);
      if (disconnected) update(true);
      disconnected = false;
    };
    stream.onerror = () => {
      setLive(false);
      disconnected = true;
    };
    stream.addEventListener('refresh', event => {
      update(event.data === 'all');
    });
    const timer = setInterval(() => {
      if (stream.readyState !== EventSource.OPEN || Date.now() - lastHistoryRefresh >= 300_000)
        update(true);
    }, 60_000);
    return () => {
      stream.close();
      clearInterval(timer);
    };
  }, []);
  return live;
}
