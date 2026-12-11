'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Layers3, Pencil, Search } from 'lucide-react';
import styles from './archetype-picker.module.css';

interface ArchetypePickerProps {
  id: string;
  value: string;
  names: string[];
  onChange: (name: string) => void;
  placeholder?: string;
  disabled?: boolean;
  validationMessage?: string;
}

const keyOf = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function ArchetypePicker({ id, value, names, onChange, placeholder, disabled, validationMessage = '' }: ArchetypePickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [browseAll, setBrowseAll] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState({ above: false, height: 264 });
  const key = keyOf(value);
  const listId = id + '-list';
  const options = open ? names.filter(name => browseAll || keyOf(name).includes(key)) : [];
  const custom = open && !!key && !options.some(name => keyOf(name) === key);
  const count = options.length + Number(custom);
  const activeId = open && active >= 0 && active < count ? listId + '-' + active : undefined;

  function show(all: boolean) {
    setActive(-1);
    setBrowseAll(all);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function select(index: number) {
    onChange(options[index] ?? value.trim());
    input.current?.focus({ preventScroll: true });
    close();
  }

  useEffect(() => { input.current?.setCustomValidity(validationMessage); }, [validationMessage]);

  // Keep the list within both the on-screen keyboard viewport and the dialog's scroll region.
  useLayoutEffect(() => {
    if (!open || !root.current) return;
    const field = root.current;
    const dialog = field.closest('[role="dialog"]');
    const viewport = window.visualViewport;
    function position(event?: Event) {
      if (event?.target instanceof Node && list.current?.contains(event.target)) return;
      const rect = field.getBoundingClientRect();
      const bounds = dialog?.getBoundingClientRect();
      const top = Math.max(viewport?.offsetTop ?? 0, bounds?.top ?? 0);
      const bottom = Math.min(viewport ? viewport.offsetTop + viewport.height : window.innerHeight, bounds?.bottom ?? Infinity);
      const below = bottom - rect.bottom - 8;
      const above = rect.top - top - 8;
      const flip = below < 205 && above > below;
      setPlacement({ above: flip, height: Math.max(0, Math.min(264, flip ? above : below)) });
    }
    position();
    const observer = new ResizeObserver(() => position());
    observer.observe(field);
    if (dialog) observer.observe(dialog);
    document.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    function closeOutside(event: PointerEvent) {
      if (!field.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
      document.removeEventListener('pointerdown', closeOutside, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    const menu = list.current;
    if (!menu || !activeId) return;
    const option = document.getElementById(activeId);
    if (!option) return;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, [activeId]);

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        show(true);
        setActive(event.key === 'ArrowDown' ? 0 : Math.max(0, names.length - 1));
      } else if (count) {
        const next = event.key === 'ArrowDown' ? active + 1 : active <= 0 ? count - 1 : active - 1;
        setActive(next % count);
      }
    } else if (open && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (activeId) select(active);
      else close();
    } else if (open && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      close();
    }
  }

  return (
    <div ref={root} className={styles.field} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close();
    }}>
      <Search size={16} className={styles.search} aria-hidden />
      <input id={id} ref={input} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId} autoComplete="off" required disabled={disabled} value={value}
        placeholder={placeholder} className={styles.input} onKeyDown={handleKey}
        onFocus={() => show(names.some(name => keyOf(name) === key))} onClick={() => { if (!open) show(false); }}
        onChange={event => { onChange(event.target.value); show(false); if (list.current) list.current.scrollTop = 0; }} />
      <button type="button" tabIndex={-1} disabled={disabled} className={styles.toggle}
        aria-label={open ? 'Hide archetypes' : 'Browse archetypes'} aria-expanded={open} aria-controls={open ? listId : undefined}
        onMouseDown={event => event.preventDefault()} onClick={() => {
          if (open) close();
          else { input.current?.focus(); show(true); }
        }}><ChevronDown size={16} aria-hidden /></button>
      {open && !disabled && <div className={styles.popup} data-above={placement.above} style={{ maxHeight: placement.height }}>
        <div className={styles.heading} aria-hidden><Layers3 size={14} />Archetypes<span>{options.length}</span></div>
        <ul ref={list} id={listId} role="listbox" aria-label="Suggested archetypes" className={styles.options}>
          {Array.from({ length: count }, (_, index) => {
            const isCustom = index === options.length;
            const name = isCustom ? value.trim() : options[index];
            return (
              <li key={isCustom ? 'custom:' + name : 'name:' + name} id={listId + '-' + index} role="option"
                aria-selected={index === active} className={styles.option} data-active={index === active}
                onMouseDown={event => event.preventDefault()} onClick={() => select(index)}>
                {isCustom && <Pencil size={13} aria-hidden />}
                <span>{name}</span>
                {isCustom ? <small>Custom name</small> : key && keyOf(name) === key && <Check size={15} aria-hidden />}
              </li>
            );
          })}
        </ul>
        {!count && <p className={styles.empty}>Type a deck name to add it.</p>}
      </div>}
    </div>
  );
}
