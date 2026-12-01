import { useLottie } from "lottie-react";

interface LottiePlayerProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  animationData: any;
  className?: string;
  loop?: boolean;
}

/** Loaded only when an animation is actually shown; keeps lottie-react out of startup. */
export default function LottiePlayer({ animationData, className, loop = true }: LottiePlayerProps) {
  const { View } = useLottie({ animationData, loop, className, "aria-hidden": true });
  return View;
}
