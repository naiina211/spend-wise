import { useCallback, useEffect, useState } from "react";

/** Load data when the component mounts or `deps` change. Keeps showing old data while reloading, and
 *  ignores responses that arrive after the component is gone or the inputs changed. */
export function useFetch(fetcher, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    fetcher({ signal: controller.signal })
      .then((data) => active && setState({ data, error: null, loading: false }))
      .catch((error) => active && setState({ data: null, error, loading: false }));
    return () => { active = false; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  /** Change the loaded data locally (for example to show "read" instantly). The next reload is the truth. */
  const mutate = useCallback((update) => setState((s) => ({ ...s, data: s.data ? update(s.data) : s.data })), []);
  return { ...state, reload, mutate };
}
