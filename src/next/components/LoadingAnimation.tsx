import { LazyLottie } from "@/next/components/LazyLottie";
import loadingAnimation from "@/next/assets/lotties/loading.json";
import { cn } from "@/next/lib/utils";

export function LoadingAnimation({ className }: { className?: string }) {
  return <LazyLottie animationData={loadingAnimation} className={cn("size-12", className)} />;
}
