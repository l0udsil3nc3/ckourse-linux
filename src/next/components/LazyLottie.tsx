import { lazy, Suspense } from "react";

const LottiePlayer = lazy(() => import("./LottiePlayer"));

interface LazyLottieProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  animationData: any;
  className?: string;
  loop?: boolean;
}

/** Suspense renders nothing: the surrounding page already communicates loading. */
export function LazyLottie({ animationData, className, loop = true }: LazyLottieProps) {
  return (
    <Suspense fallback={null}>
      <LottiePlayer animationData={animationData} className={className} loop={loop} />
    </Suspense>
  );
}
