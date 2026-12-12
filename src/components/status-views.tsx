import { MapPinArea, WarningCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

// The Worker answers in one call; these follow its pipeline at about the pace it runs, so the wait reads as work.
const STEPS = [
  "Finding the address",
  "Searching live closures, events and hearings with Tavily",
  "Reading permits and 311 requests from DataSF",
  "Pulling the city's own pages with Tavily extract",
  "Claude is writing your briefing",
  "Putting everything on the map",
];
const STEP_MS = [1200, 3500, 2500, 3000, 9000];

export function LoadingView() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (step >= STEPS.length - 1) return;
    const t = setTimeout(() => setStep((s) => s + 1), STEP_MS[step]);
    return () => clearTimeout(t);
  }, [step]);

  return (
    <div className="grid gap-4" aria-live="polite" aria-busy="true">
      <ol className="grid gap-2 text-sm">
        {STEPS.map((label, i) => (
          <li key={label} className={i > step ? "flex items-center gap-2.5 text-muted-foreground/50" : "flex items-center gap-2.5"}>
            {i < step ? (
              <span className="grid size-4 place-items-center rounded-full bg-primary/20 text-[10px] text-primary">✓</span>
            ) : i === step ? (
              <Spinner size="sm" />
            ) : (
              <span className="size-4 rounded-full border border-current opacity-40" />
            )}
            {label}
          </li>
        ))}
      </ol>
      <div className="grid gap-2">
        <Skeleton className="h-6 w-4/5" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    </div>
  );
}

export function EmptyView() {
  return (
    <Empty className="border-0 py-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <MapPinArea />
        </EmptyMedia>
        <EmptyTitle>What's happening on your block?</EmptyTitle>
        <EmptyDescription>
          Type a San Francisco address or pick an example. You get building permits and recent 311 requests from DataSF, live closures, events and
          hearings found by Tavily, and a briefing from Claude that cites every claim.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function ErrorView({ message }: { message: string }) {
  return (
    <Alert variant="destructive">
      <WarningCircle weight="bold" />
      <AlertTitle>Couldn't decode that block</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
