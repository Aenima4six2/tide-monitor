import { useState } from 'react';
import { formTime, stamp, timeChoices } from '../../formatting/time.ts';

export function TimeField({
  name,
  label,
  original,
  zone,
  required,
  min = '2000-01-01T00:00',
}: {
  name: string;
  label: string;
  original: number | null;
  zone: string;
  required?: boolean;
  min?: string;
}) {
  const [value, setValue] = useState(formTime(original, zone));
  const choices = timeChoices(value, zone);
  return (
    <label className="field">
      {label}
      <input
        type="datetime-local"
        name={name}
        value={value}
        onChange={event => setValue(event.target.value)}
        min={min}
        required={required}
      />
      {choices.length > 1 && (
        <select
          name={name + 'Offset'}
          aria-label={`${label} daylight saving occurrence`}
          defaultValue={
            original && choices.includes(Math.floor(original / 60_000) * 60_000)
              ? Math.floor(original / 60_000) * 60_000
              : choices[0]
          }
        >
          {choices.map(t => (
            <option key={t} value={t}>
              {stamp(t, zone)}
            </option>
          ))}
        </select>
      )}
      {value && !choices.length && (
        <span className="form-error">This time falls in the daylight saving clock change.</span>
      )}
    </label>
  );
}

export function readTime(data: FormData, name: string, zone: string) {
  const wall = String(data.get(name) ?? '');
  if (!wall) return null;
  const possibilities = timeChoices(wall, zone);
  if (!possibilities.length)
    throw new Error('Choose a valid local time for each entered timestamp.');
  const selected = Number(data.get(name + 'Offset'));
  return possibilities.includes(selected) ? selected : possibilities[0];
}
