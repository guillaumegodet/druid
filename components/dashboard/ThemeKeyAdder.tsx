// Search field that adds a subject (subfield or topic) to a theme selection: up to 8 matches from 2 letters typed.
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

export const ThemeKeyAdder: React.FC<{
  candidates: readonly string[];
  selected: readonly string[];
  placeholder: string;
  onAdd: (key: string) => void;
}> = ({ candidates, selected, placeholder, onAdd }) => {
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const taken = new Set(selected);
    return candidates.filter((k) => !taken.has(k) && k.toLowerCase().includes(q)).slice(0, 8);
  }, [query, candidates, selected]);

  return (
    <div className="relative w-full max-w-sm">
      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="w-full pl-7 py-1 text-xs"
        placeholder={placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)} />
      {matches.length > 0 && (
        <Card variant="strong" className="absolute z-10 mt-1 w-full p-1 flex flex-col gap-0.5 max-h-48 overflow-y-auto">
          {matches.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                onAdd(k);
                setQuery('');
              }}
              className="text-left px-2.5 py-1 rounded-md text-xs text-foreground hover:bg-accent/20 dark:hover:bg-accent/15 cursor-pointer"
            >
              {k}
            </button>
          ))}
        </Card>
      )}
    </div>
  );
};
