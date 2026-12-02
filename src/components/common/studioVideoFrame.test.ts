// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { captureStudioVideoLastFrame } from "./studioVideoFrame";

afterEach(() => vi.restoreAllMocks());

it("seeks near the end and captures a bounded first-frame image", async () => {
  const createElement = document.createElement.bind(document);
  let video: HTMLVideoElement | undefined;
  let seekTime = 0;
  vi.spyOn(document, "createElement").mockImplementation((name, options) => {
    const element = createElement(name, options);
    if (name === "video") {
      video = element as HTMLVideoElement;
      Object.defineProperties(video, {
        duration: { value: 8 },
        videoWidth: { value: 1920 },
        videoHeight: { value: 1080 },
        currentTime: { set(value: number) { seekTime = value; queueMicrotask(() => video?.dispatchEvent(new Event("seeked"))); } },
      });
    }
    return element;
  });
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,AAAA");

  const framePromise = captureStudioVideoLastFrame("blob:http://localhost/original");
  video?.dispatchEvent(new Event("loadeddata"));
  const frame = await framePromise;

  expect(seekTime).toBeCloseTo(7.92);
  expect(drawImage).toHaveBeenCalledOnce();
  expect(frame).toBe("data:image/jpeg;base64,AAAA");
});
