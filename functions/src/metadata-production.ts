import jsPsychMetadata, { parseCSVForWrite, parseJsonData } from '@jspsych/metadata';
import { Metadata } from './interfaces';
import { ExtractionResult } from './metadata-derived-files.js';

export interface ProducedMetadata extends ExtractionResult {
  metadata: Metadata;
  // Parsed rows of the main data table, used as buildPsychDSDataFiles' mainRows
  // (and, for CSV, for unnamed-column detection). generate() does NOT flatten
  // nested columns here: the rows keep their nested object/array values, which
  // objectsToCSV then serialises as JSON strings in the main CSV (lossless) —
  // the dotted expansion (response.Q0, mouse_tracking_data.x) lives only in
  // variableMeasured and the sidecars. For JSON this is the parsed trial array;
  // for CSV it is parsed from the original text via the library's parseCSV.
  mainRows: Array<Record<string, unknown>>;
  // The original CSV text, verbatim, when the submission was CSV — passed to
  // buildPsychDSDataFiles as mainContent so the main data CSV keeps its exact
  // bytes (column order, quoting) instead of being re-serialised from mainRows.
  // Undefined for JSON submissions, and for CSV that only parsed with lenient
  // quoting: Psych-DS validators parse strictly, so copying those bytes into
  // data/ would produce an invalid file. The main CSV is then re-serialised
  // from mainRows; data/raw/ still holds the untouched original.
  mainContent?: string;
}

// What a payload with nothing to describe gets told. In practice: an empty
// trial array, or text that is neither JSON nor a CSV with a header row.
export const NO_COLUMNS_MESSAGE =
  'No columns were found in the submitted data, so Psych-DS metadata could not be generated. ' +
  'The data must be a JSON array of trials or a CSV with a header row.';

// Internal marker: the payload parsed as JSON but wasn't a trial array. Kept
// private so it can only be thrown/caught here, never matched by message text.
class NotATrialArrayError extends Error {}

export default async function produceMetadata(data: string): Promise<ProducedMetadata> {

    // Initializes the metadata object.
    var metadata = new jsPsychMetadata(); // eslint-disable-line no-var

    // Parse the payload exactly once. parseJsonData is the library's own
    // parser (the CLI and frontend run it too): a bare trial array — the
    // standard jsPsych/DataPipe payload — passes through unchanged, and the
    // nonstandard-but-possible { "trials": [...] } wrapper is unwrapped to its
    // array. If that parse fails, the payload is CSV text instead.
    let csvFlag: boolean;
    let jsonRows: Array<Record<string, unknown>> | undefined;
    try {
      const parsed = parseJsonData(data);
      if (!Array.isArray(parsed)) {
        // Valid JSON, but not a trial array (e.g. a bare object). This is a
        // real input error, not a "fall back to CSV" signal, so flag it with a
        // dedicated marker rather than a message string — that way a coincidental
        // parse error from the library carrying the same text can't be mistaken
        // for it below.
        throw new NotATrialArrayError();
      }
      jsonRows = parsed as Array<Record<string, unknown>>;
      csvFlag = false;
    } catch (e) {
      if (e instanceof NotATrialArrayError) throw new Error('Data must be an array of trials');
      csvFlag = true;
    }

    // For CSV, parse once up front too and hand generate() the same rows used
    // for mainRows below, instead of generate() re-parsing the text itself.
    const csv = csvFlag ? await parseCSVForWrite(data) : undefined;

    // Generates the metadata. The vendored @jspsych/metadata (see
    // functions/metadata/) changed generate()'s signature to
    // generate(data, metadata={}, ext='json'|'csv', options={}) — the 3rd arg
    // is now a string extension, not the boolean csv flag the old fork used.
    // Passing a pre-parsed array (rather than the raw string) skips generate()'s
    // own internal parse for both formats; ext is still passed for its other
    // format-dependent behavior (e.g. id-column detection).
    //
    // The seed descriptor (generate()'s 2nd argument) is always an empty
    // object: it used to be an unauthenticated caller's metadataOptions body
    // parameter, which let any participant set or overwrite dataset-level
    // fields (name, author, license, @context) that then persisted into every
    // later merge. Removed 2026-09-15 — see docs/provider-migration-design.md.
    // A researcher-controlled equivalent belongs on the experiment document
    // instead, as separate follow-up work.
    const ext: 'json' | 'csv' = csvFlag ? 'csv' : 'json';
    const rows = (csv ? csv.rows : jsonRows) as Array<Record<string, unknown>>;
    await metadata.generate(rows, {}, ext);

    const incomingMetadata: Metadata = metadata.getMetadata() as Metadata;

    if (!incomingMetadata.variableMeasured?.length || !incomingMetadata.variableMeasured[0].name) {
      // Reaches the researcher twice: as the API response's `message`, and as
      // the `detail` line in the dashboard's rejected-submissions panel. So it
      // names the cause they can act on -- the submission had no columns -- not
      // the symptom on this side of the library call.
      throw new Error(NO_COLUMNS_MESSAGE);
    }

    // Nested array/object columns that generate() expanded into dotted
    // sub-variables; their per-row data is returned so callers can write
    // sidecar CSVs (see metadata-derived-files.ts).
    return {
      metadata: incomingMetadata,
      extractedArrays: metadata.getExtractedArrays(),
      extractedObjects: metadata.getExtractedObjects(),
      joinKeys: metadata.getArrayJoinKeys(),
      // Same rows array passed to generate() above — see the mainRows doc
      // comment for why sharing (rather than re-parsing) is intentional.
      mainRows: rows,
      mainContent: csv?.verbatimSafe ? data : undefined,
    };
  }
