import { useEffect, useState } from "react";
import type { GymList } from "../../../shared/gym/types";
import type { GymApi } from "./api";
import { messageOf } from "./ui";

/** Load the complete branch library despite the API's 100-record page limit. */
export function useFoodImageLibrary(api: GymApi, revision: number, enabled = true) {
  const [state, setState] = useState<{ data?: GymList; error: string; loading: boolean }>({ error: "", loading: true });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ error: "", loading: true });
    const load = async () => {
      try {
        const first = await api.request<GymList>("/food-images?page=1&limit=100", "GET", undefined, controller.signal);
        const pages = [first];
        for (let start = 2; start <= first.meta.totalPages; start += 8) {
          const pageNumbers = Array.from({ length: Math.min(8, first.meta.totalPages - start + 1) }, (_, index) => start + index);
          const batch = await Promise.all(pageNumbers.map(page =>
            api.request<GymList>(`/food-images?page=${page}&limit=100`, "GET", undefined, controller.signal),
          ));
          pages.push(...batch);
        }
        if (!controller.signal.aborted) {
          setState({ data: { ...first, data: pages.flatMap(page => page.data) }, error: "", loading: false });
        }
      } catch (cause) {
        if (!controller.signal.aborted) setState({ error: messageOf(cause), loading: false });
      }
    };
    void load();
    return () => controller.abort();
  }, [api, revision, enabled]);

  return state;
}
