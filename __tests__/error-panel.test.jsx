import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ChakraProvider } from "@chakra-ui/react";
import { system } from "../lib/theme";
import "@testing-library/jest-dom";

// Same shape as finalize-control.test.jsx: ErrorPanel calls /api/clearerrors
// with a Bearer token from auth.currentUser.
const mockGetIdToken = jest.fn(() => Promise.resolve("id-token-123"));
jest.mock("../lib/firebase", () => ({
  auth: { currentUser: { uid: "user-1", getIdToken: () => mockGetIdToken() } },
  db: {},
}));

import ErrorPanel, { DELAYED_NOTE, METADATA_KEPT_NOTE, formatErrorTime } from "../components/dashboard/ErrorPanel";

function renderPanel(props) {
  return render(
    <ChakraProvider value={system}>
      <ErrorPanel experimentId="exp-1" {...props} />
    </ChakraProvider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetIdToken.mockClear();
  mockGetIdToken.mockImplementation(() => Promise.resolve("id-token-123"));
  global.fetch = jest.fn();
});

const recentTimestamp = { seconds: Math.floor(Date.now() / 1000) - 60 * 60 * 3, nanoseconds: 0 };

describe("ErrorPanel — rendering", () => {
  it("renders nothing when there is nothing to show", () => {
    const { container } = renderPanel({ errors: [], totalCount: 0 });
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when the visible count is 0 because everything has been cleared", () => {
    const { container } = renderPanel({
      errors: [{ error: "A", time: recentTimestamp }],
      totalCount: 1,
      logErrorCleared: 1,
      errorsClearedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the singular headline for one rejection", () => {
    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    expect(
      screen.getByText("One submission to this experiment was rejected.")
    ).toBeInTheDocument();
  });

  it("renders the plural headline with the count SINCE THE LAST CLEAR, not the lifetime count", () => {
    renderPanel({
      errors: [{ error: "A", time: recentTimestamp }],
      totalCount: 9,
      logErrorCleared: 5,
    });
    expect(
      screen.getByText("4 submissions to this experiment were rejected.")
    ).toBeInTheDocument();
  });

  it("renders a relative-time sentence and never the retired 'running record' copy", () => {
    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    expect(screen.getByText(/The most recent was/i)).toBeInTheDocument();
    // The relative phrase itself renders in its own element (it carries a
    // `title` with the absolute time), so it is queried separately.
    expect(screen.getByText(/hours? ago/i)).toBeInTheDocument();
    expect(screen.queryByText(/running record/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/live alarm/i)).not.toBeInTheDocument();
  });

  it("puts the absolute time on the relative phrase as a title attribute", () => {
    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    const relative = screen.getByText(/hours? ago/i);
    expect(relative).toHaveAttribute("title");
    expect(relative.getAttribute("title")).not.toBe("");
  });

  it("renders just the first sentence when count > 0 but no row has a usable time", () => {
    renderPanel({ errors: [], totalCount: 2 });
    expect(
      screen.getByText("DataPipe refused these submissions.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/The most recent was/i)).not.toBeInTheDocument();
  });

  it("renders 'on <string>' for a legacy preformatted time, since a relative time is impossible for it", () => {
    renderPanel({ errors: [{ error: "A", time: "19/09/2026, 13:00:18 GMT-4" }], totalCount: 1 });
    // Whole-sentence match: unlike the relative-time case, this branch has
    // no nested element (no title-bearing span), so the entire sentence is
    // one run of sibling text nodes under the same <Text>.
    expect(
      screen.getByText(
        "DataPipe refused these submissions. The most recent was on 19/09/2026, 13:00:18 GMT-4."
      )
    ).toBeInTheDocument();
  });

  it("renders no filled error Alert -- the quiet SectionPanel/StatusIndicator treatment has no role=alert element", () => {
    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders the headline but no accordion when count > 0 and there are no visible rows", () => {
    renderPanel({ errors: [], totalCount: 3 });
    expect(
      screen.getByText("3 submissions to this experiment were rejected.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/Show what was rejected/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/most recent of/i)).not.toBeInTheDocument();
  });

  it("still renders a 'Clear this list' button in that no-visible-rows case", () => {
    renderPanel({ errors: [], totalCount: 3 });
    expect(screen.getByRole("button", { name: /clear this list/i })).toBeInTheDocument();
  });
});

describe("ErrorPanel — Time column", () => {
  // "19/09/2026, 18:33:48 GMT-4" was dropping "GMT-4" onto a second line at
  // normal widths. getComputedStyle is meaningful here -- Chakra/Emotion
  // injects a real <style> tag that jsdom's CSSOM parses, so this reads the
  // actual cascaded value rather than a prop that may or may not have been
  // wired through to CSS.
  it("keeps the header and cell text on one line", () => {
    renderPanel({
      errors: [{ error: "A", time: recentTimestamp }],
      totalCount: 1,
    });

    const header = screen.getByText("Time");
    expect(getComputedStyle(header).whiteSpace).toBe("nowrap");

    const cell = screen.getByText(formatErrorTime(recentTimestamp));
    expect(getComputedStyle(cell).whiteSpace).toBe("nowrap");
  });
});

describe("ErrorPanel — the refusal that keeps the data", () => {
  const row = (error) => ({ error, message: "m", detail: "d", time: recentTimestamp });

  it("says the raw data was kept on a METADATA_ERROR row, and only there", () => {
    renderPanel({
      errors: [row("FILE_EXISTS"), row("METADATA_ERROR"), row("INVALID_DATA")],
      totalCount: 3,
    });
    fireEvent.click(screen.getByText("Show what was rejected"));
    // One note for the one METADATA_ERROR row: api-data.ts keeps the pending
    // copy for that code alone, so saying it on any other row would be false.
    expect(screen.getAllByText(METADATA_KEPT_NOTE)).toHaveLength(1);
  });

  it("does not claim the submissions never reached storage", () => {
    renderPanel({ errors: [row("METADATA_ERROR")], totalCount: 1 });
    expect(screen.queryByText(/did not reach your storage provider/)).toBeNull();
    expect(screen.getByText(/DataPipe refused these submissions\./)).toBeInTheDocument();
  });
});

describe("ErrorPanel — uploads that were delayed, not rejected", () => {
  // A real researcher's log: both files were queued and stored by a retry,
  // and the panel told them DataPipe had refused both. Written before the
  // `queued` flag existed, so only the codes identify them.
  const unflagged = [
    {
      error: "UPLOAD_EXCEPTION",
      message: "An unexpected error occurred while uploading the data to the storage provider",
      detail: "Collision cache rehydration failed: Zenodo listing failed: 504 Gateway Time-out",
      time: recentTimestamp,
    },
    {
      error: "UPLOAD_ERROR",
      message: "An error occurred while uploading the data to the storage provider",
      osfStatus: 504,
      time: recentTimestamp,
    },
  ];

  it("never calls them rejected or refused, even without the queued flag", () => {
    renderPanel({ errors: unflagged, totalCount: 2 });
    expect(screen.getByText("2 files could not be stored right away.")).toBeInTheDocument();
    expect(screen.getByText(/This data was not rejected/)).toBeInTheDocument();
    expect(screen.queryByText(/were rejected|refused/i)).not.toBeInTheDocument();
    expect(screen.getByText("Show what happened")).toBeInTheDocument();
  });

  it("counts each kind separately in a mixed list, and marks only the delayed rows", () => {
    renderPanel({
      errors: [{ error: "INVALID_DATA", message: "m", time: recentTimestamp }, ...unflagged],
      totalCount: 3,
    });
    expect(
      screen.getByText("1 submission was rejected, and 2 files could not be stored right away.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Show what happened"));
    expect(screen.getAllByText(DELAYED_NOTE)).toHaveLength(2);
  });
});

describe("ErrorPanel — clearing", () => {
  it("POSTs to /api/clearerrors with the bearer token and experiment ID", async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ message: "Success" }) });

    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    fireEvent.click(screen.getByRole("button", { name: /clear this list/i }));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe("/api/clearerrors");
    expect(options.method).toBe("POST");
    expect(options.headers.Authorization).toBe("Bearer id-token-123");
    expect(JSON.parse(options.body)).toEqual({ experimentID: "exp-1" });
  });

  it("shows an inline error and leaves the list rendered when the request fails", async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({ error: "boom" }) });

    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    fireEvent.click(screen.getByRole("button", { name: /clear this list/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(
      screen.getByText(/could not clear this list/i)
    ).toBeInTheDocument();
    // The list is untouched -- still showing the same headline.
    expect(
      screen.getByText("One submission to this experiment was rejected.")
    ).toBeInTheDocument();
  });

  it("disables the button while the request is in flight", async () => {
    let resolveFetch;
    global.fetch.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      })
    );

    renderPanel({ errors: [{ error: "A", time: recentTimestamp }], totalCount: 1 });
    const button = screen.getByRole("button", { name: /clear this list/i });
    fireEvent.click(button);

    await waitFor(() => expect(button).toBeDisabled());

    resolveFetch({ ok: true, status: 200, json: () => Promise.resolve({ message: "Success" }) });
    // Let the resulting setClearing(false) settle so it lands inside act().
    await waitFor(() => expect(button).not.toBeDisabled());
  });
});
