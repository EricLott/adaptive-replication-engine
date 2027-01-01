import { useState } from "react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  Button,
} from "@fluentui/react-components";
import {
  BookOpen20Regular,
  FolderOpen20Regular,
  DocumentCheckmark20Regular,
  DataBarHorizontal20Regular,
  BranchFork20Regular,
  SoundWaveCircle20Regular,
  History20Regular,
} from "@fluentui/react-icons";
import { Modal } from "./design";

const topics = [
  {
    title: "Check a spreadsheet range",
    icon: <DataBarHorizontal20Regular />,
    steps: [
      <>
        In <b>Studies</b>, select <b>Debt and growth</b>. Adaptive uses a Python script to check an
        extract from the authors’ 2013 correction workbook. Open <b>Source</b> to inspect the 20 rows.
      </>,
      <>
        The value matches the short formula. Select <b>Include all 20 rows</b> to change the last row
        from 44 to 49 on a copy. Only Belgium adds a number. Its 25 years count as one country mean.
      </>,
      <>
        Compare the signs of the two results. Open <b>Run log</b> to see the formula and the skipped
        cells. The paper’s original −0.1% preceded a separate cleanup in the correction workbook.
      </>,
    ],
  },
  {
    title: "Check a published result",
    icon: <BookOpen20Regular />,
    steps: [
      <>
        In <b>Studies</b>, choose <b>Django code review</b>. Open <b>Source</b> and compare Table 2 on page
        4 with the three saved checks.
      </>,
      <>
        Select <b>Run study</b>, then <b>Start run</b>. The authors marked 44 of 50 cases as genuine. The
        code should return 88% precision.
      </>,
      <>
        Test how much one decision matters. Change a single Y to N on a copy. Precision falls to 86%. This
        checks the calculation. A person still needs to judge each case.
      </>,
    ],
  },
  {
    title: "Bring your own paper and code",
    icon: <FolderOpen20Regular />,
    steps: [
      <>
        Select <b>New study</b>. Choose a PDF, Markdown or text file. Add a folder, ZIP file or public
        GitHub repository with the full commit ID.
      </>,
      <>
        Use a small Python script or notebook with local data. The runner supports standard Python and
        simple local modules. It has no internet access or native packages such as NumPy.
      </>,
      <>
        Open <b>Source</b>. Check the paper text, the data and the entry file. Use <b>Preview</b> to switch
        files. Check the original PDF if a table looks incomplete.
      </>,
    ],
  },
  {
    title: "Connect a table row to a printed number",
    icon: <DocumentCheckmark20Regular />,
    steps: [
      <>
        In <b>Source</b>, select <b>Set comparison rules</b>. If the script prints <code>gap = 0.42</code>,
        enter <code>gap</code> as the output key. Use <code>result</code> for one bare number.
      </>,
      <>
        Pick the reported value or type it yourself. Check the location and units. Choose an exact match,
        decimal places or a maximum difference before you run the code.
      </>,
      <>
        Save the comparison. Select <b>Run study</b>. A blocked run gives no answer. An output that is
        missing or repeated needs review. A difference means a completed calculation fell outside the rule.
      </>,
    ],
  },
  {
    title: "Test one change",
    icon: <DataBarHorizontal20Regular />,
    steps: [
      <>
        Start from a completed comparison in <b>Results</b>. Under <b>Sensitivity test</b>, choose the CSV
        or TSV file to change.
      </>,
      <>
        Remove one row, omit a minimum or maximum, or replace a single value. Row 1 is the first row after
        the header.
      </>,
      <>
        Choose <b>Run test</b>. Compare the bars and use the measure list to switch outputs. The changed
        data stays separate from the original comparison.
      </>,
    ],
  },
  {
    title: "Ask a question or start a voice session",
    icon: <SoundWaveCircle20Regular />,
    steps: [
      <>
        Select <b>Ask</b> in a study. Try <b>Suggest next step</b>. You decide whether to follow the
        suggestion. Calculations and comparisons always run on your device.
      </>,
      <>
        Connect Gemini or a signed-in Antigravity CLI in <b>Settings</b>. Inspect <b>Evidence summary</b>{" "}
        before switching on online chat. Chat also sends your question and up to three prior exchanges.
      </>,
      <>
        For voice, choose Gemini, select <b>Voice</b> and approve the microphone. You can listen, read
        captions, mute or end the call. Online requests can cost money. End the call to stop usage.
      </>,
    ],
  },
  {
    title: "Teach Adaptive a path repair",
    icon: <BranchFork20Regular />,
    steps: [
      <>
        After a repair matches, open <b>Review the setup repair</b>, then <b>Review for reuse</b>. Check the
        data itself. A matching name alone is insufficient.
      </>,
      <>
        Record a review on a second, different dataset with the same path change. In <b>Repair rules</b>,
        check both runs and activate the rule.
      </>,
      <>
        Opt in when starting another run. If exactly one file fits, Adaptive tries a second copy. The first
        failure stays in the log. Disable the rule at any time.
      </>,
    ],
  },
  {
    title: "Replay a run or share evidence",
    icon: <History20Regular />,
    steps: [
      <>
        Open a past attempt from <b>Run history</b>. In <b>Run log</b>, check the code output, failure
        details and input identifiers.
      </>,
      <>
        Use <b>Replay this run</b> for the old inputs and comparison rules. Use <b>Run study</b> in{" "}
        <b>Source</b> for the latest rules.
      </>,
      <>
        Choose <b>Export report</b>. Use HTML for reading, Markdown for notes or JSON for other tools.
        Review file names and logs before sharing the file.
      </>,
    ],
  },
];

export function WorkspaceGuide() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button appearance="subtle" icon={<BookOpen20Regular />} onClick={() => setOpen(true)}>
        Workspace guide
      </Button>
      {open && (
        <Modal
          title="Workspace guide"
          close={() => setOpen(false)}
          actions={
            <Button appearance="primary" onClick={() => setOpen(false)}>
              Done
            </Button>
          }
        >
          <Accordion className="workspace-guide" defaultOpenItems={[0]} collapsible>
            {topics.map(({ title, icon, steps }, i) => (
              <AccordionItem key={title} value={i}>
                <AccordionHeader expandIconPosition="end" icon={icon}>
                  {title}
                </AccordionHeader>
                <AccordionPanel>
                  <ol>
                    {steps.map((step, j) => (
                      <li key={j}>{step}</li>
                    ))}
                  </ol>
                </AccordionPanel>
              </AccordionItem>
            ))}
          </Accordion>
        </Modal>
      )}
    </>
  );
}
