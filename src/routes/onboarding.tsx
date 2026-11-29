import { createFileRoute } from "@tanstack/react-router";
import { WelcomeStep } from "@/features/onboarding/WelcomeStep";

export const Route = createFileRoute("/onboarding")({
  component: WelcomeStep,
});
