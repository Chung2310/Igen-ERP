function IllustrationFrame({ src }: { src: string }) {
  return (
    <span aria-hidden="true" className="block aspect-video w-full overflow-hidden bg-surface-container">
      <img src={src} alt="" className="size-full object-cover" loading="eager" decoding="async" />
    </span>
  );
}

export function UploadMediaIllustration() {
  return <IllustrationFrame src="/marketing-suite/illustrations/media-upload.jpg" />;
}

export function AiCreateIllustration() {
  return <IllustrationFrame src="/marketing-suite/illustrations/media-ai.jpg" />;
}

export function VideoEditIllustration() {
  return <IllustrationFrame src="/marketing-suite/illustrations/media-video.jpg" />;
}

export function IgenAiIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M11.5 4.5H6.5A2.5 2.5 0 0 0 4 7v10.5A2.5 2.5 0 0 0 6.5 20H17a2.5 2.5 0 0 0 2.5-2.5v-5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="m4.5 16.5 4.4-4.4a1 1 0 0 1 1.4 0l3.2 3.2m-1.2-1.2 1.8-1.8a1 1 0 0 1 1.4 0l3.5 3.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 2.5 19.05 5.15 21.7 6.2 19.05 7.25 18 9.9 16.95 7.25 14.3 6.2 16.95 5.15 18 2.5Z"
        fill="currentColor"
      />
    </svg>
  );
}
