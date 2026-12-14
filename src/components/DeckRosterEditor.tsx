'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Layers3, Plus, X } from 'lucide-react';
import { ArchetypePicker } from './ArchetypePicker';
import { getAllDeckArchetypes } from '@/lib/firebaseService';
import seed from '@/data/archetypes.json';
import type { DeckArchetype, PlayerDeck } from '@/types';

// The roster picker and live background previews share the same catalog read.
export function useDeckArchetypes(enabled = true) {
    const [decks, setDecks] = useState<DeckArchetype[]>([]);
    useEffect(() => {
        if (!enabled) return;
        let active = true;
        getAllDeckArchetypes()
            .then(data => { if (active) setDecks(data); })
            .catch(() => {}); // Bundled names and artwork are still available.
        return () => { active = false; };
    }, [enabled]);
    return decks;
}

const emptyPrimary: PlayerDeck = { archetypeId: '', archetypeName: '', isMain: true };

export function DeckRosterEditor({ decks, archetypes, onChange, disabled }: {
    archetypes: DeckArchetype[];
    decks: PlayerDeck[];
    onChange: (decks: PlayerDeck[]) => void;
    disabled?: boolean;
}) {
    const fieldId = useId();
    const [catalog, setCatalog] = useState(seed);
    const choices = useMemo(() => {
        const byName = new Map(catalog.map(name => [name.toLowerCase(), { name, id: '' }]));
        for (const deck of archetypes) byName.set(deck.name.toLowerCase(), deck);
        return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
    }, [catalog, archetypes]);
    const names = useMemo(() => choices.map(choice => choice.name), [choices]);
    const rows = decks.length ? decks : [emptyPrimary];

    useEffect(() => {
        const controller = new AbortController();
        fetch('/api/archetypes', { signal: controller.signal })
            .then(async response => {
                if (!response.ok) return;
                const names: string[] = await response.json();
                if (!controller.signal.aborted) setCatalog(names);
            })
            .catch(() => {});
        return () => controller.abort();
    }, []);

    function changeName(index: number, value: string) {
        const key = value.trim().toLowerCase();
        const choice = choices.find(choice => choice.name.toLowerCase() === key);
        onChange(rows.map((deck, i) => i === index ? {
            ...deck,
            archetypeName: value,
            archetypeId: choice?.id || (deck.archetypeName.trim().toLowerCase() === key ? deck.archetypeId : ''),
        } : deck));
    }

    function removeDeck(index: number) {
        const remaining = rows.filter((_, i) => i !== index);
        if (rows[index].isMain && remaining.length) {
            remaining[0] = { ...remaining[0], isMain: true };
        }
        onChange(remaining);
    }

    return (
        <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-slate-600/70 p-4">
            <legend className="px-2 font-semibold text-white"><Layers3 className="mr-2 inline h-4 w-4 text-amber-300" aria-hidden="true" />Decks</legend>
            <p className="text-sm text-slate-300">Your primary deck appears on the leaderboard and is preselected when recording matches.</p>
            {rows.map((deck, index) => {
                const nameId = fieldId + '-name-' + index;
                const key = deck.archetypeName.trim().toLowerCase();
                const duplicate = !!key && rows.some((other, i) => i !== index && other.archetypeName.trim().toLowerCase() === key);
                return (
                    <div key={index} className="flex flex-wrap items-end gap-x-3 gap-y-2">
                        <div className="min-w-0 basis-full sm:min-w-36 sm:flex-1">
                            <label htmlFor={nameId} className="mb-1 block text-sm font-medium text-slate-200">Deck {index + 1}</label>
                            <ArchetypePicker id={nameId} value={deck.archetypeName} names={names}
                                onChange={name => changeName(index, name)} disabled={disabled}
                                validationMessage={duplicate ? 'Each deck can only appear once.' : !key ? 'Enter a deck name.' : ''}
                                placeholder="Search or enter a deck name" />
                        </div>
                        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-slate-200">
                            <input type="radio" name={fieldId + '-primary'} checked={deck.isMain} aria-label={'Use deck ' + (index + 1) + ' as primary'}
                                onChange={() => onChange(rows.map((row, i) => ({ ...row, isMain: i === index })))} className="accent-amber-400" />
                            Primary
                        </label>
                        {rows.length > 1 && (
                            <button type="button" aria-label={'Remove deck ' + (index + 1)} onClick={() => removeDeck(index)}
                                className="grid h-10 w-10 place-items-center rounded-md text-slate-300 hover:bg-slate-700 hover:text-white">
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                );
            })}
            <button type="button" disabled={!rows.every(deck => deck.archetypeName.trim())}
                onClick={() => onChange([...rows, { ...emptyPrimary, isMain: false }])}
                className="flex items-center gap-2 rounded-md border border-slate-500 px-3 py-2 text-sm text-white hover:bg-slate-700 disabled:opacity-50">
                <Plus className="h-4 w-4" aria-hidden="true" />Add deck
            </button>
        </fieldset>
    );
}
