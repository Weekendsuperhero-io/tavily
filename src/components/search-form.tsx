import { MagnifyingGlass, Stop } from "@phosphor-icons/react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AskInput } from "@/lib/api";

export const EXAMPLES: { label: string; input: AskInput }[] = [
  { label: "Mission & 16th now", input: { q: "", loc: "16th St and Mission St" } },
  { label: "Civic Center now", input: { q: "", loc: "1 Dr Carlton B Goodlett Pl" } },
  {
    label: "Open a coffee shop",
    input: { q: "I want to open a small coffee shop here. What permits do I need, and what is going on nearby that could affect it?", loc: "2000 Mission St" },
  },
  { label: "What's being built?", input: { q: "What construction is planned on this block, and is there a hearing I can attend?", loc: "1 Market St" } },
  { label: "Report a problem", input: { q: "Who do I contact about illegal dumping here, and has it been reported already?", loc: "24th St and Mission St" } },
];

interface Props {
  value: AskInput;
  onChange: (v: AskInput) => void;
  onSubmit: (v: AskInput) => void;
  onStop: () => void;
  loading: boolean;
}

export function SearchForm({ value, onChange, onSubmit, onStop, loading }: Props) {
  const id = useId();
  const submit = () => {
    const v = { q: value.q.trim(), loc: value.loc.trim() };
    if (v.q || v.loc) onSubmit(v);
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-loc`}>Address or intersection</Label>
        <Input
          id={`${id}-loc`}
          value={value.loc}
          onChange={(e) => onChange({ ...value, loc: e.target.value })}
          placeholder="2000 Mission St, or 16th & Valencia"
          autoComplete="street-address"
          enterKeyHint="search"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-q`} className="justify-between">
          Question <span className="font-normal text-muted-foreground">optional</span>
        </Label>
        <Textarea
          id={`${id}-q`}
          rows={2}
          value={value.q}
          onChange={(e) => onChange({ ...value, q: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Leave blank for: what's happening on this block right now?"
          className="min-h-16 resize-none"
        />
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Examples">
        {EXAMPLES.map((ex) => (
          <Button
            key={ex.label}
            type="button"
            variant="secondary"
            size="xs"
            className="rounded-full px-2.5"
            disabled={loading}
            onClick={() => {
              onChange(ex.input);
              onSubmit(ex.input);
            }}
          >
            {ex.label}
          </Button>
        ))}
      </div>

      <div className="flex items-center gap-3">
        {loading ? (
          <Button type="button" variant="glass" border className="flex-1" onClick={onStop}>
            <Stop weight="fill" /> Stop
          </Button>
        ) : (
          <Button type="submit" variant="default" className="flex-1" disabled={!value.q.trim() && !value.loc.trim()}>
            <MagnifyingGlass weight="bold" /> Decode it
          </Button>
        )}
        <span className="hidden text-muted-foreground text-xs sm:inline">
          <Kbd>⌘</Kbd> <Kbd>↵</Kbd> in the question
        </span>
      </div>
    </form>
  );
}
