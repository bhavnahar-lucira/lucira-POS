'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';

import TicketFileThumb from '@/components/features/ticketing/TicketFileThumb';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCategories } from '@/hooks/catalog/useCategoryFilters';
import { useAttributeOptions, useKaratOptions } from '@/hooks/catalog/useCatalogFilterOptions';
import { uploadTicketFile } from '@/services/ticketingService';
import { prepareTicketFile } from '@/lib/ticketing/prepareTicketFile';
import { TICKET_FILE_TYPES, TICKET_MAX_FILES } from '@/lib/ticketing/constants';
import { ticketCategoryName } from '@/lib/ticketing/categoryName';
import { useStoneOptions } from '@/hooks/ticketing/useStoneOptions';
import { EMPTY_DESIGN_SPECS, EMPTY_DIAMOND_ROW, EMPTY_GEMSTONE_ROW, GENDER_OPTIONS, designSpecsForForm, withCentreStone } from '@/lib/ticketing/designSpecs';
import APP_CONFIG from '@/constants/appConfig';

export const EMPTY_SPECS = {
  category: '', metal: '', karat: '', size: '', budget: '', gold_weight: '', requirement_notes: '', description: '',
  ...EMPTY_DESIGN_SPECS,
};

export function specsFromTicket(specs = {}) {
  const filled = Object.fromEntries(Object.keys(EMPTY_SPECS).map((key) => [key, specs[key] ?? EMPTY_SPECS[key]]));
  // Older tickets may hold OrnaVerse's spelling (e.g. "Men's Earrings"); show the POS label so the select matches.
  return { ...filled, ...designSpecsForForm(specs), category: ticketCategoryName(filled.category) };
}

function Field({ label, required, htmlFor, children, className = '' }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && <Label htmlFor={htmlFor}>{label} {required && <span className="text-destructive">*</span>}</Label>}
      {children}
    </div>
  );
}

function Group({ title, children }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

export function NameSelect({ id, value, onChange, options, placeholder, disabled }) {
  return (
    <Select value={value || ''} onValueChange={onChange} disabled={disabled}>
      {/* data-[size=default] overrides a plain h-11, so the height is set the same way: as tall as the text boxes. */}
      <SelectTrigger id={id} className="w-full rounded-lg data-[size=default]:h-11">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-64 overflow-y-auto">
        {/* A saved value that is no longer in the list (older tickets) still shows and stays selected. */}
        {[...new Set(value ? [...options, value] : options)].map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * Diamond or gemstone rows: shape / weight (ct) / clarity, plus the gemstone itself for gemstones. At least one row
 * is always shown; untouched rows are dropped (and blanks saved as "NA") when the ticket is saved.
 */
function StoneRows({ rows: savedRows, emptyRow, onChange, onCentreStone, noun, idPrefix, shapeNames, colorNames, clarityNames, typeNames }) {
  const rows = savedRows?.length ? savedRows : [emptyRow];
  const setRow = (index, key) => (value) => onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const isEmpty = (row) => !row.is_centre_stone && Object.entries(row).every(([k, v]) => k === 'is_centre_stone' || !String(v ?? '').trim());
  const Noun = noun.replace(/^\w/, (c) => c.toUpperCase());
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, i) => (
        <div key={i} className={`grid grid-cols-1 items-end gap-3 ${typeNames ? 'sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_0.9fr_0.7fr_1fr_1fr_auto_auto]' : 'sm:grid-cols-2 lg:grid-cols-[1.2fr_0.9fr_0.7fr_1fr_1fr_auto_auto]'}`}>
          {typeNames && (
            <Field label={i === 0 ? Noun : ''} htmlFor={`${idPrefix}type-${i}`}>
              <NameSelect id={`${idPrefix}type-${i}`} value={row.type} onChange={setRow(i, 'type')} options={typeNames} placeholder={`Select ${noun}`} />
            </Field>
          )}
          <Field label={i === 0 ? `${Noun} shape` : ''} htmlFor={`${idPrefix}shape-${i}`}>
            <NameSelect id={`${idPrefix}shape-${i}`} value={row.shape} onChange={setRow(i, 'shape')} options={shapeNames} placeholder="Select shape" />
          </Field>
          <Field label={i === 0 ? `${Noun} weight (ct)` : ''} htmlFor={`${idPrefix}weight-${i}`}>
            <Input
              id={`${idPrefix}weight-${i}`} className="h-11" type="number" min="0" step="0.001" inputMode="decimal"
              value={row.weight} onChange={(e) => setRow(i, 'weight')(e.target.value)}
            />
          </Field>
          <Field label={i === 0 ? `${Noun} pieces` : ''} htmlFor={`${idPrefix}pieces-${i}`}>
            <Input
              id={`${idPrefix}pieces-${i}`} className="h-11" type="number" min="0" step="1" inputMode="numeric"
              value={row.pieces ?? ''} onChange={(e) => setRow(i, 'pieces')(e.target.value)}
            />
          </Field>
          <Field label={i === 0 ? `${Noun} colour` : ''} htmlFor={`${idPrefix}color-${i}`}>
            <NameSelect id={`${idPrefix}color-${i}`} value={row.color ?? ''} onChange={setRow(i, 'color')} options={colorNames} placeholder="Select colour" />
          </Field>
          <Field label={i === 0 ? (typeNames ? `${Noun} quality` : `${Noun} clarity`) : ''} htmlFor={`${idPrefix}clarity-${i}`}>
            <NameSelect id={`${idPrefix}clarity-${i}`} value={row.clarity} onChange={setRow(i, 'clarity')} options={clarityNames} placeholder={typeNames ? "Select quality" : "Select clarity"} />
          </Field>
          <label htmlFor={`${idPrefix}centre-${i}`} className="flex h-11 cursor-pointer items-center gap-2 text-sm whitespace-nowrap text-foreground">
            <Checkbox
              id={`${idPrefix}centre-${i}`} checked={row.is_centre_stone === true}
              onCheckedChange={(checked) => onCentreStone(rows, i, checked === true)}
            />
            Make Center Stone
          </label>
          <Button
            type="button" variant="ghost" size="icon" className="size-11 text-muted-foreground"
            onClick={() => onChange(rows.filter((_, j) => j !== i))} disabled={rows.length === 1 && isEmpty(row)}
            aria-label={`Remove ${noun} ${i + 1}`}
          >
            <Trash2 size={16} aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="h-9 w-fit gap-1.5" onClick={() => onChange([...rows, emptyRow])} disabled={rows.length >= 20}>
        <Plus size={14} aria-hidden="true" /> Add {noun}
      </Button>
    </div>
  );
}

const uniqueNames = (items, key) => [...new Set(items.map((i) => i[key]).filter(Boolean))];

/**
 * Customer requirement + reference files, shared by the new-ticket form and the
 * "update request" dialog. `files` holds newly uploaded files ({ id, url, file_name, type }).
 */
export default function TicketRequestFields({
  specs, onSpecsChange, files, onFilesChange, existingFileCount = 0, requireFiles, requireBudget, maxFiles = TICKET_MAX_FILES, idPrefix = 'ticket',
}) {
  const fileInputRef = useRef(null);
  const [isUploading, setIsUploading] = useState(false);

  const { data: categories = [] } = useCategories();
  const { options: metalOptions } = useAttributeOptions(APP_CONFIG.ATTRIBUTE_TYPES.METAL_COLOR);
  const { options: karatOptions } = useKaratOptions();
  // Diamond / gemstone options come from OrnaVerse's own Diamond and Color Stone items (see useStoneOptions).
  const stoneOptions = useStoneOptions();

  const set = (key) => (value) => onSpecsChange({ ...specs, [key]: value });
  const setFromInput = (key) => (e) => set(key)(e.target.value);
  // One centre stone per product: ticking a diamond or gemstone row unticks every other row in both sections.
  const setCentreStone = (key) => (shownRows, index, checked) => {
    const next = { ...specs, [key]: shownRows };
    onSpecsChange({ ...next, ...withCentreStone(next, checked ? key : null, checked ? index : -1) });
  };

  const handleFilesSelected = async (event) => {
    const selected = [...event.target.files];
    event.target.value = '';
    const room = maxFiles - files.length - existingFileCount;
    if (selected.length > room) toast.error(`You can add ${Math.max(room, 0)} more file(s).`);

    const uploaded = [];
    setIsUploading(true);
    for (const file of selected.slice(0, Math.max(room, 0))) {
      if (!TICKET_FILE_TYPES.includes(file.type)) {
        toast.error(`${file.name}: only JPG, PNG or PDF files are allowed.`);
        continue;
      }
      try {
        uploaded.push(await uploadTicketFile(await prepareTicketFile(file)));
      } catch (err) {
        toast.error(`${file.name}: ${err.message}`);
      }
    }
    setIsUploading(false);
    if (uploaded.length) onFilesChange([...files, ...uploaded]);
  };

  return (
    <div className="flex flex-col gap-5">
      <Group title="Design">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Category" required htmlFor={`${idPrefix}-category`}>
            <NameSelect
              id={`${idPrefix}-category`}
              value={specs.category}
              onChange={set('category')}
              options={uniqueNames(categories, 'type_name').map(ticketCategoryName)}
              placeholder="Select category"
            />
          </Field>
          <Field label="Size" htmlFor={`${idPrefix}-size`}>
            <Input id={`${idPrefix}-size`} className="h-11" value={specs.size} onChange={setFromInput('size')} placeholder="e.g. 12" maxLength={100} />
          </Field>
          <Field label="Budget (₹)" required={requireBudget} htmlFor={`${idPrefix}-budget`}>
            <Input id={`${idPrefix}-budget`} className="h-11" type="number" min="0" inputMode="decimal" value={specs.budget} onChange={setFromInput('budget')} />
          </Field>
        </div>
      </Group>

      <Group title="Metal">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Karat" htmlFor={`${idPrefix}-karat`}>
            <NameSelect id={`${idPrefix}-karat`} value={specs.karat} onChange={set('karat')} options={karatOptions.map((o) => o.label)} placeholder="Select karat" />
          </Field>
          <Field label="Color" htmlFor={`${idPrefix}-metal`}>
            <NameSelect id={`${idPrefix}-metal`} value={specs.metal} onChange={set('metal')} options={metalOptions.map((o) => o.label)} placeholder="Select color" />
          </Field>
          <Field label="Weight (g)" htmlFor={`${idPrefix}-gold`}>
            <Input id={`${idPrefix}-gold`} className="h-11" type="number" min="0" step="0.001" inputMode="decimal" value={specs.gold_weight} onChange={setFromInput('gold_weight')} />
          </Field>
        </div>
      </Group>

      <Group title="Design details">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Reference design no." htmlFor={`${idPrefix}-refdesign`}>
            <Input id={`${idPrefix}-refdesign`} className="h-11" value={specs.reference_design_no} onChange={setFromInput('reference_design_no')} placeholder="e.g. LJ-R00175" maxLength={100} />
          </Field>
          <Field label="Gender" htmlFor={`${idPrefix}-gender`}>
            <NameSelect id={`${idPrefix}-gender`} value={specs.gender} onChange={set('gender')} options={GENDER_OPTIONS} placeholder="Select gender" />
          </Field>
        </div>
      </Group>

      <Group title="Diamonds">
        <StoneRows
          rows={specs.diamond_details} emptyRow={EMPTY_DIAMOND_ROW} onChange={set('diamond_details')} onCentreStone={setCentreStone('diamond_details')}
          noun="diamond" idPrefix={`${idPrefix}-d`} shapeNames={stoneOptions.diamond.shapes}
          colorNames={stoneOptions.diamond.colors} clarityNames={stoneOptions.diamond.clarities}
        />
      </Group>

      <Group title="Gemstones">
        <StoneRows
          rows={specs.gemstone_details} emptyRow={EMPTY_GEMSTONE_ROW} onChange={set('gemstone_details')} onCentreStone={setCentreStone('gemstone_details')}
          noun="gemstone" idPrefix={`${idPrefix}-g`} shapeNames={stoneOptions.gemstone.shapes}
          colorNames={stoneOptions.gemstone.colors} clarityNames={stoneOptions.gemstone.clarities}
          typeNames={stoneOptions.gemstone.types}
        />
      </Group>

      <Field label="Customer requirement" required htmlFor={`${idPrefix}-notes`}>
        <Textarea
          id={`${idPrefix}-notes`}
          rows={4}
          maxLength={2000}
          value={specs.requirement_notes}
          onChange={setFromInput('requirement_notes')}
          placeholder="Design, finish, engraving, occasion, deadline…"
        />
      </Field>

      <Field label="Description / discount & offer" htmlFor={`${idPrefix}-description`}>
        <Textarea
          id={`${idPrefix}-description`}
          rows={3}
          maxLength={2000}
          value={specs.description}
          onChange={setFromInput('description')}
          placeholder="Any discount or offer promised to the customer, other notes…"
        />
      </Field>

      <Field label="Reference images" required={requireFiles}>
        <div className="flex flex-wrap gap-2">
          {files.map((file) => (
            <TicketFileThumb key={file.id} file={file} onRemove={() => onFilesChange(files.filter((f) => f.id !== file.id))} />
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading || files.length + existingFileCount >= maxFiles}
            className="size-24 flex-col gap-1 text-xs"
          >
            <ImagePlus size={20} aria-hidden="true" />
            {isUploading ? 'Uploading…' : 'Add files'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">JPG, PNG or PDF · up to {maxFiles} files</p>
        <input
          ref={fileInputRef}
          type="file"
          accept={TICKET_FILE_TYPES.join(',')}
          multiple
          className="hidden"
          onChange={handleFilesSelected}
        />
      </Field>
    </div>
  );
}
