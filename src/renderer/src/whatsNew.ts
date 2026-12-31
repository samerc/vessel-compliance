export type WhatsNewTag = 'New' | 'Improved' | 'Fixed'

export interface WhatsNewItem {
  tag: WhatsNewTag
  text: string
  /** Feature registry id (src/features.ts): shows a "Try it" button that opens it */
  featureId?: string
}

export interface WhatsNewEntry {
  version: string
  /**
   * A hot-update (same version, new build): a short id of its own. The newest entry of the
   * installed version is shown once per user; an update entry is shown from here, not GitHub
   */
  update?: string
  date: string
  items: WhatsNewItem[]
}

/**
 * Add a new entry at the TOP whenever you ship a new version (the version string must match
 * package.json exactly), or a hot-update worth telling users about (same version + `update`).
 * Only what users notice and use: no bug fixes or small changes.
 */
export const WHATS_NEW: WhatsNewEntry[] = [
  {
    version: '8.1.0',
    update: 'policy-cover-review',
    date: '2026-12-29',
    items: [
      {
        tag: 'New',
        text: 'Brokers have their own tab in the Directory: each broker with its vessels by fleet, policies, renewals, broking license, registration and other documents. Choose them once with "Choose the brokers"; policies entered as broker with a company that is not one can then be changed to direct client together.',
        featureId: 'brokers'
      },
      {
        tag: 'New',
        text: 'Check before signing, for the policies typed in Word: open the vessel, Policies, Check before signing. The app reads the Word files in the folder of the vessel and shows what differs from the quotation, from the vessel and between the policy and its debit and credit advices. Every check is kept, with who made it. Home, the vessel page and the signed scan window say when a policy was not checked, or was changed in Word after its check.'
      },
      {
        tag: 'New',
        text: 'Write an endorsement for any policy, made in the app or typed by hand: open the vessel, Policies, Endorsement. Pick what changes; the Word file is made in our format and saved in the folder of the policy. Hull and P&I can be done together, each with its own number.'
      },
      {
        tag: 'New',
        text: 'Additional or return premium on an endorsement, for any policy: enter the annual premium, the app works out the pro-rata, the NCB and the payments, and makes the debit and credit advices with it.'
      },
      {
        tag: 'New',
        text: 'Each case of an endorsement has a list of wordings to choose from. Edit the text and save it as a new wording, or change the lists in Policy Settings, Document texts, Endorsements.',
        featureId: 'policy-settings'
      },
      {
        tag: 'New',
        text: 'Replace several blue cards together, after a change of flag, name or owner, or to name another company: they start on the date you give, end when the old ones did, and get the next number (-2, -3). For a policy typed in Word: open the vessel, Policies, Blue cards. The app reads the cards in the folder of the vessel and saves the new ones beside them in Word.'
      },
      {
        tag: 'New',
        text: 'War declaration: open an approved war quotation and make the declaration of each vessel. The Word file is saved in the folder of the vessel, before the policy exists. Mark it as approved when the reinsurer answers, or reissue it to correct it. The war policy can be prepared meanwhile and gets its number after the approval; this can be switched off in Policy Settings, War, Declaration.',
        featureId: 'policy-settings'
      },
      {
        tag: 'New',
        text: 'Cancel a policy with its reason, with a return premium or without calculation. For a policy typed in Word the app then writes the cancellation endorsement with its credit advice, also after a vessel is sold.'
      },
      {
        tag: 'New',
        text: 'Policies of one vessel with different brokers: when the vessel is sold, choose who cancels. The other policies stay active, with a reminder on the vessel and on Home, until their own broker or client cancels, from the same date or another.'
      },
      {
        tag: 'New',
        text: 'Mistakes can be corrected: put a cancelled policy back in force, undo the sale of a vessel in one step from its Actions menu, and restore a policy deleted from a vessel. If the cancellation was already sent, the app writes the endorsement that puts the policy back.'
      },
      {
        tag: 'New',
        text: 'Tell the reinsurer: when a war policy is cancelled or endorsed, a reminder stays on the vessel and on Home until you mark the reinsurer as told.'
      },
      {
        tag: 'New',
        text: 'The app warns when a vessel already has an active policy of the same type for the same days.'
      },
      {
        tag: 'New',
        text: 'Edit Policy shows the whole policy in one screen: period, insured, premium, warranties, deductibles, conditions... Everything is saved as you type and changes the policy only, without a revised quotation. For a fleet, the app asks which other policies get the same change.'
      },
      {
        tag: 'New',
        text: 'Review tab on a policy: read it as it will be printed, next to what is missing and what differs from the quotation. A policy is reviewed before it is exported for signing or signed. The person who prepared it can review it too.'
      },
      {
        tag: 'New',
        text: 'Add assured on a policy: add a missing company, even a new one, in one step. It can go on the vessel at the same time.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'document-design',
    date: '2026-12-28',
    items: [
      {
        tag: 'New',
        text: 'Policies, Debit Advices and Credit Advices made in the app now look like the ones we type in Word.'
      },
      {
        tag: 'New',
        text: 'Change how they look in Policy Settings, Document Design: text size, margins, spaces, footer, how the vessel is written and more. Preview it on a policy before you save.',
        featureId: 'policy-settings'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'vessel-from-scan',
    date: '2026-12-28',
    items: [
      {
        tag: 'New',
        text: 'Add a vessel from a signed policy: choose From scan on the Vessels page and the app fills the vessel, its class and its assureds from the scan, then files the policy. On a vessel already in the app, it offers to add the details that are missing.',
        featureId: 'signed-scan'
      },
      {
        tag: 'New',
        text: 'A vessel without a folder: the app finds the folder with its name, or offers to create one next to the other vessels of the same assureds or fleet.'
      },
      {
        tag: 'New',
        text: 'Signed endorsements are listed under their policy on the vessel page: a click opens the PDF. When one changes the flag, name, class, owners or managers, the app offers to update the vessel, and you check each change first.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'home-and-approvals',
    date: '2026-12-25',
    items: [
      {
        tag: 'New',
        text: 'Home is now your to-do list: policies to renew, quotations without an answer, signed policies to file, documents to get and surveys that are due. A line leaves by itself when the work is done.',
        featureId: 'dashboard'
      },
      {
        tag: 'New',
        text: 'Quotations are Accepted by themselves when the policy is scanned or added, or marked as Lost with a note. The list shows until when each one is valid, with a tab for those about to end.',
        featureId: 'quotations'
      },
      {
        tag: 'New',
        text: 'Edit an approved quotation that was not sent yet: it keeps its number, no revision needed. Before approving again you see what changed. Whoever cannot approve has Send for approval.'
      },
      {
        tag: 'New',
        text: 'Renewals keeps the date the quotation was sent and the date the policy was sent. Choosing the status fills its date.',
        featureId: 'renewals'
      },
      {
        tag: 'New',
        text: 'The vessel page shows covers, documents and surveys at a glance under the name. Click a premium, date or number of a policy to change it, and the copy button to copy it.'
      },
      {
        tag: 'New',
        text: 'Faster everywhere: Quick look opens a side panel without leaving the list, Previous and Next go through the list you came from, Undo appears after a delete or a status change, and a right click on a misspelled word suggests corrections.'
      },
      {
        tag: 'Improved',
        text: 'Policies, scans and documents go to the folder of the year the policy starts. Near a renewal the app asks which year. Folders, on the vessel page, shows and changes the folders.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'report-builder',
    date: '2026-12-24',
    items: [
      {
        tag: 'New',
        text: 'A new Report Builder. Choose what to list (vessels, companies, fleets or policies), click the columns you want, also from what is linked to it: the premium per cover, owners and managers with their contacts, missing documents. Filter on anything or tick exact vessels, group, and see the totals at once. Excel, PDF, save and share. Ready-made reports to start from, such as the particulars and premium of a fleet.',
        featureId: 'report-builder'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'shorter-menu',
    date: '2026-12-24',
    items: [
      {
        tag: 'Improved',
        text: 'A shorter menu. Nothing is gone, some pages moved: Fleets is a tab in Vessels; Survey Follow-Up is in Surveys; Fleet Analytics is in Reports; policies still active after their end date and the quarterly view are in Renewals; the customer compliance report is in Compliance Center, Document Alerts, By customer; Activity Log is in Settings. Ctrl+K finds them all.'
      },
      {
        tag: 'Improved',
        text: 'The app fits every window size. In a small window the lists hide their less important columns and say which (Show all brings them back), and the menu shrinks to icons; on a large screen the lists use the whole width. The top of a quotation or policy stays in view while you scroll. On the vessel page, Copy details, Vessel sold, Set inactive and Delete are under Actions.'
      },
      {
        tag: 'New',
        text: 'The Policies page lists every policy, also those only recorded on a vessel page. Search by number, vessel or customer; a click opens the policy or the vessel.',
        featureId: 'policies'
      },
      {
        tag: 'Improved',
        text: 'Sanctions to review: each name appears once with all its matches, and the weekly check sends one summary instead of a notification per name.',
        featureId: 'compliance-sanctions'
      },
      {
        tag: 'New',
        text: "Add from scan (vessel page, Policies tab): scan the signed policies in one PDF, even Hull, P&I and War together. The app finds each policy, fills its record from the pages, shows last year's values under each field and suggests them where the scan says nothing. You check, then Save all adds the policies and files their documents.",
        featureId: 'signed-scan'
      },
      {
        tag: 'New',
        text: 'Annual premium on a policy shorter than a year (vessel page, Policies tab): enter it, or let the app work it out from the days, and the renewal quotation takes it as the previous premium. Add from scan reads it from the pages. With an NCB or UPCC there is also the premium before the discount, worked out from the debit advice and open to change.'
      },
      {
        tag: 'New',
        text: 'The email of signed documents can hold several policies of the vessel: tick them under "Also in this email". Each keeps its own premium dates.'
      },
      {
        tag: 'New',
        text: 'File documents takes several files of one type: join them into one PDF, or keep the current one and send the older ones to History. The app suggests which, you check. The eye button previews any file before you file it.',
        featureId: 'document-filing'
      },
      {
        tag: 'New',
        text: 'Add assured in one step: company, role, address and papers together. Drop all the papers at once, the app suggests each type and files them in the vessel folder. Each role of a company can have its own address. The same form is on the Add vessel screen, so a vessel and its assureds are entered in one go.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'renewal-increase',
    date: '2026-12-23',
    items: [
      {
        tag: 'New',
        text: 'Add Vessel takes all the details in one form: flag, type, year, GT, class, call sign and fleet. Paste from email fills it from the text a broker or owner sent.',
        featureId: 'new-vessel'
      },
      {
        tag: 'New',
        text: 'When you link a certificate, the app reads its expiry date from the file, scans included, and fills it in with the words it found. Check it, then save. When the date is not clear the field stays empty.'
      },
      {
        tag: 'Improved',
        text: 'Setting a vessel active again asks which of its policies come back; those still in force are ticked.'
      },
      {
        tag: 'New',
        text: 'Signed scan (vessel page, Policies tab, for policies made outside the app): open the signed set from your scan folder and the app reads it, splits it into its documents and names them. You check the list and click Save all. It warns when the policy number on the pages is not the one of the record, and fills the empty dates and premium of the record. The files go in the PDF folder of the policy, and the T&C are added behind the policy with the page numbers continuing. Prepare email then opens the covering email in Outlook with the files attached: the survey warranties, instalment dates and missing documents are filled in the app, and you add the recipients and send it. The Files and Email buttons on the policy bring you back to them later. Document types, file names and the email texts are set in Policy Settings, Signed Scans; your scan folder in My Profile.',
        featureId: 'signed-scan'
      },
      {
        tag: 'New',
        text: "Renew dialog: renew one vessel or several of its fleet together. Each vessel comes in with last year's terms: from its policy, or from its vessel record and last quotation (the record wins where they differ, and the dialog shows where). It shows last year's premium before and after NCB / UPCC, asks which alternative was taken, and pro-rata vessels renew for a full year. Vessels from different quotations keep their own deductibles and conditions."
      },
      {
        tag: 'New',
        text: 'A vessel can have its own NCB rate in a fleet quotation (beside the NCB tick in the Premium tab); the export words it, e.g. "10% (5% for one vessel)" naming the vessel.'
      },
      {
        tag: 'Improved',
        text: "Creating a renewal policy no longer closes the vessel's current cover early: it stays current (marked Renewed) until its own end date. When a cover ends and the vessel has no renewal, the Policy Expiry Warnings group gets a notification that day."
      },
      {
        tag: 'New',
        text: "Policy setup warns when the policy start differs from the date in the quotation's period wording, with a button to use either date. With no earlier record of the cover, the start comes from that wording."
      },
      {
        tag: 'New',
        text: 'Cancelling a policy (Cancel Policy, Vessel sold) no longer returns its non-refundable part (a non-refundable 1st instalment or percentage). A tick box refunds it anyway for an exception.'
      },
      {
        tag: 'Improved',
        text: 'A signed policy (in the app or by hand) can no longer be edited or deleted: changes go through an endorsement or a new revision. An administrator can unlock a policy signed by mistake, giving a reason that goes into the activity log.'
      },
      {
        tag: 'Improved',
        text: "Creating a Hull policy fills the vessel record's empty fields from the quotation: H&M and IV values, deductible, AMD, General Average, NCB / UPCC, coverage code (e.g. 280) and, when there is no IV, the H&M premium before discounts. What was already typed on the record stays."
      },
      {
        tag: 'Improved',
        text: 'A policy keeps its premium before discounts with the NCB and UPCC taken off; Policy Detail shows the breakdown, and the vessel record of a P&I, FD&D or War policy gets the premium before discounts.'
      },
      {
        tag: 'New',
        text: 'Check before exporting: a policy that is not signed yet lists what is still missing (an insured with no address, no bank, instalments that do not add up to the premium, a blue card with no port or addressee, a draft number) with a button to fix each, and the exports ask before going ahead.'
      },
      {
        tag: 'Improved',
        text: "A vessel's Policies tab shows each policy's period and whether it is a draft or signed, with Open policy to go straight to it. Its dates and number follow the policy, so they are changed on the policy."
      },
      {
        tag: 'Improved',
        text: 'Converting a quotation: each vessel starts from the end of its own current policy, the expiry follows the inception, and the quoted premium is shown beside the one on the policy with a button to use it.'
      },
      {
        tag: 'New',
        text: 'Renewal premiums by %: beside each previous premium, type an increase (e.g. 5) and the premium is set to the previous one plus that %, rounded so the instalments are whole. Type the premium instead and the % follows. On a fleet, "Increase all vessels by" prices every vessel at once.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'pro-rata-cancellation',
    date: '2026-12-18',
    items: [
      {
        tag: 'New',
        text: 'Pro-Rata calculator: Excel export and Print, and "Fill from a policy" to work out a cancellation (expiry, premium, NCB/UPCC and commission are filled from the policy; what is missing is left to type). It now counts to the hour.',
        featureId: 'calc-premium'
      },
      {
        tag: 'New',
        text: 'NCB/UPCC reclaimed on a cancellation: choose "For the period on risk" (the discount x the days on risk / the policy days) or "The full discount", in the calculator, Cancel Policy and Vessel sold.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'deductible-presets',
    date: '2026-12-10',
    items: [
      {
        tag: 'New',
        text: 'Deductible presets: save a list of P&I deductibles with default amounts (Quotation Settings > P&I / FD&D > Deductibles), then add them to a quotation in one click with "Apply preset" on its Deductibles tab.'
      },
      {
        tag: 'New',
        text: 'Sanctions hits are reviewed where they are found: in a quotation, click the sanctions badge at the top, then "Review the hits" to clear or sanction without going to the Compliance Center (also in Convert to Policy).'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'blue-card-period-new-broker',
    date: '2026-12-10',
    items: [
      {
        tag: 'New',
        text: 'Blue cards for part of the policy: pick 1, 3 or 6 months (or type any dates) when issuing a card or in Convert to Policy.'
      },
      {
        tag: 'New',
        text: 'Adding a policy on a vessel: a broker not in the Directory yet can be created from the broker search ("+ Create ...").'
      },
      {
        tag: 'New',
        text: "Loss record: each vessel's IMO, owners and managers print under its name instead of a long table at the top, and you can add your own text before and after the record."
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'policy-per-vessel-details',
    date: '2026-12-10',
    items: [
      {
        tag: 'New',
        text: 'Convert to Policy with several vessels: a bar "All vessels | each vessel" on every step. On a vessel, set its own alternative, period and instalments, commission, bank, subjectivities, blue cards or section order; Review shows one card per policy.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'vessel-registry-data-quality',
    date: '2026-11-30',
    items: [
      {
        tag: 'New',
        text: 'Vessels: a Registry No. field for vessels without an IMO number. Documents print it when there is no IMO, and search finds it. A mistyped IMO number is flagged as you type.'
      },
      {
        tag: 'New',
        text: 'Compliance Center > Data Quality lists vessels with no valid IMO or registry number, or no type, flag, class, built year or GT. Mark one "Leave as is" to take it off the list.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'survey-excel-import',
    date: '2026-11-26',
    items: [
      {
        tag: 'New',
        text: "Surveys: Import from Excel on a vessel's Surveys tab brings in the surveys and defects of a defects workbook (area, kind, last update, history, due dates, P&I / H&M line). Importing a newer version updates them."
      },
      {
        tag: 'Improved',
        text: 'P&I deductibles: the per-vessel amounts stay folded while every vessel has the same deductible; open them to give a vessel its own amount.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'sale-cancellation-letters',
    date: '2026-11-18',
    items: [
      {
        tag: 'New',
        text: 'Vessel sold now cancels the active policies at the date and time of sale, with each return premium worked out pro-rata (NCB/UPCC reclaim when you tick it, the broker commission for the credit advice). With no new owner the vessel is set to inactive.'
      },
      {
        tag: 'Improved',
        text: 'Statement of Account / Letter Invoice: bank details, the customer address from the Directory, columns kept per report, and long cells moved to * notes under the table.',
        featureId: 'report-statement'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'paste-vessel-details',
    date: '2026-11-11',
    items: [
      {
        tag: 'New',
        text: 'Quoting a new vessel? In the Vessel tab, New Vessel > Paste from email: paste the details the broker sent (GT: ..., Flag: ..., Built ...) and the name, IMO, years, GT, flag, type, class and call sign fill in for you to check.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'assured-per-policy',
    date: '2026-11-05',
    items: [
      {
        tag: 'New',
        text: 'Each policy now shows who was assured under it, and the Assured tab of a vessel has a History view. Removing or adding an assured asks what happens on each active policy.'
      },
      {
        tag: 'New',
        text: 'Vessel sold: one step on the vessel page for the date, new name and new owners. Policies keep the name the vessel had when they started.'
      },
      {
        tag: 'Improved',
        text: 'Loss Record prints the assureds of each policy, finds vessels by former names and lets you type what is missing.'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'policy-signing-lists',
    date: '2026-11-04',
    items: [
      {
        tag: 'New',
        text: 'Policies stay editable until they are signed: Assign Number when ready, sign in the app or upload the hand-signed scan; an unsigned policy follows a new revision of its quotation',
        featureId: 'policies'
      },
      {
        tag: 'New',
        text: 'NCB and UPCC templates in one place (Quotation Settings > General > NCB / UPCC): the starred one fills in when you tick NCB or UPCC'
      },
      {
        tag: 'Improved',
        text: 'Reorder any list by dragging its ⠿ handle; every pick-list and multi-choice filter works with the keyboard (type, Down / Up, Enter)'
      },
      {
        tag: 'Improved',
        text: 'Amounts: type 250k or 2.5m. Date filters have quick picks (last 30 days, this month, this year)'
      }
    ]
  },
  {
    version: '8.1.0',
    update: 'documents-sanctions',
    date: '2026-10-31',
    items: [
      {
        tag: 'New',
        text: "File documents straight from Outlook or Downloads: drop them anywhere in the app (or on a vessel's Documents tab), the vessel and document type are suggested, then the files are moved to the vessel folder, renamed and linked",
        featureId: 'document-filing'
      },
      {
        tag: 'New',
        text: 'Sanctions check of every party at each step: a warning on quotations, and Create Policy (or an endorsement naming new parties) waits until the parties are clear or Underwriting / Compliance overrides with a reason'
      }
    ]
  },
  {
    version: '8.1.0',
    date: '2026-10-05',
    items: [
      {
        tag: 'New',
        text: 'Import scanned SIC letters: the app reads the Arabic names, writes them in English and saves the entries for you to check (works offline)',
        featureId: 'sic-import-letters'
      },
      {
        tag: 'New',
        text: 'Statement of Account: upload the accounting Excel and get a statement or invoice letter on the company letterhead, in Word or PDF',
        featureId: 'report-statement'
      },
      {
        tag: 'New',
        text: 'Search or jump anywhere with Ctrl+K, and a Features page listing everything the app can do',
        featureId: 'features'
      },
      {
        tag: 'New',
        text: 'Survey reports: defects imported accurately from Word and PDF reports, time scales become due dates or due events',
        featureId: 'surveys'
      },
      {
        tag: 'New',
        text: 'Converter: edit the survey warranty wording for each policy, and set the subjectivity days (default 7)'
      },
      {
        tag: 'New',
        text: 'Policies: change the section order, subjectivity days and UPCC name of a single policy in Policy Detail',
        featureId: 'policies'
      },
      {
        tag: 'New',
        text: 'Additional discounts can be marked "not deducted from the premium", for a discount granted later; placeholders are listed under each discount'
      },
      {
        tag: 'New',
        text: 'Signed policies, war declarations and signed endorsements re-export exactly the same file every time'
      },
      {
        tag: 'Improved',
        text: 'Policy documents now match their quotation: hull conditions grouped under Hull and Machinery, Increased Value or both sections, the agreed value chosen in the converter, each alternative’s own clause wording, items scoped to other vessels left out'
      },
      {
        tag: 'Improved',
        text: 'War: the Debit Advice splits the premium into Section 1 and Section 2; same Section 1/2 wording in the editor, quotation and policy'
      },
      {
        tag: 'Improved',
        text: 'UPCC is now "Upfront Profit Continuity Credit" and its name can be edited per quotation and per policy'
      },
      {
        tag: 'Improved',
        text: 'A discount placed in the Premium section sits right below the premium'
      },
      {
        tag: 'Improved',
        text: 'The outstanding premium notice starts unchecked for a new vessel and checked for renewals'
      },
      {
        tag: 'Improved',
        text: 'Policy screen: compact instalment table, amounts in the policy’s own currency'
      },
      {
        tag: 'Improved',
        text: 'One page header style across the app, clearer buttons and dialogs, better light-mode colours'
      },
      {
        tag: 'Improved',
        text: 'Faster start-up and lists; the weekly sanctions check now runs on schedule'
      },
      { tag: 'Improved', text: 'Electron 44 and security updates, smaller installer' },
      { tag: 'Fixed', text: 'A failed save now shows an error instead of a success message' },
      {
        tag: 'Fixed',
        text: 'Policy revisions keep every choice made for the policy (limit option, subjectivities, section order and more)'
      },
      {
        tag: 'Fixed',
        text: 'Subjectivity days were not saved on policies (every policy said 7 days)'
      },
      {
        tag: 'Fixed',
        text: 'Section-2-only war cover was charged a Section 1 premium in the converter'
      },
      { tag: 'Fixed', text: 'Security: permission gaps and unsafe inputs closed' },
      {
        tag: 'Fixed',
        text: 'Many smaller fixes behind the scenes (the whole code base was reviewed and tidied)'
      }
    ]
  },
  {
    version: '7.6.0',
    date: '2026-04-23',
    items: [
      {
        tag: 'New',
        text: 'Configurable entity document types — add/edit document types for companies and persons in Admin Panel'
      },
      {
        tag: 'New',
        text: 'Quotation registry — Excel-based numbering with configurable path, cancelled numbers tracked'
      },
      {
        tag: 'New',
        text: 'Pro-rata premium with auto-detection from period text and manual override'
      },
      {
        tag: 'New',
        text: 'Outstanding premium and full premium loss notices with configurable text'
      },
      {
        tag: 'New',
        text: 'Quotation workflow enforcement — approval locks, status badges, heartbeat locking'
      },
      { tag: 'New', text: 'File path resolution for VPN/remote users with auto-detection' },
      {
        tag: 'New',
        text: 'Survey warranty template titles and {surveyor}/{dateofsurvey} placeholders'
      },
      { tag: 'Improved', text: 'AssuredManager redesigned with table + slide-in panel layout' },
      { tag: 'Improved', text: 'P&I Conditions and Hull Conditions split into sub-tabs' },
      { tag: 'Improved', text: 'Credit advice: broker header, configurable commission wording' },
      {
        tag: 'Improved',
        text: 'Quotation export: revision display, smart filenames, TBA owners, IACS first'
      },
      { tag: 'Improved', text: 'Deductible amounts show thousand separators' },
      { tag: 'Improved', text: 'Classification change confirmation (Replace or Add Alongside)' },
      { tag: 'Improved', text: 'Dashboard widget grid and card borders fixed for light themes' },
      {
        tag: 'Fixed',
        text: 'Aurora and Frost themes: proper light/dark detection across all components'
      },
      {
        tag: 'Fixed',
        text: 'War excess export: missing interest, sum insured, and premium values'
      },
      { tag: 'Fixed', text: 'Cargo warranties only visible when cargo clause is selected' },
      { tag: 'Fixed', text: 'Renewal quotations now visible in quotation list (quotationDate set)' }
    ]
  },
  {
    version: '7.3.0',
    date: '2026-04-17',
    items: [
      {
        tag: 'New',
        text: 'Customer/broker set per policy — a vessel can have different brokers for Hull and P&I'
      },
      {
        tag: 'New',
        text: 'Document types tagged by policy type — compliance reports filter by broker coverage'
      },
      {
        tag: 'New',
        text: 'LOL alternatives — offer multiple Limit of Liability options with per-option premiums'
      },
      {
        tag: 'New',
        text: 'Quotation list redesigned with view tabs, month navigator, and chip filters'
      },
      { tag: 'New', text: 'Draft numbers include type letter (e.g., DRAFT-P-0001)' },
      {
        tag: 'Improved',
        text: 'Policy types and quotation types unified in one place (Admin Panel)'
      },
      {
        tag: 'Improved',
        text: 'Vessel types use FK references — renaming updates all vessels instantly'
      },
      { tag: 'Improved', text: 'Fleet dropdown is searchable with inline fleet creation' },
      { tag: 'Improved', text: 'Warranty ordering respects master list order' },
      { tag: 'Fixed', text: 'Classification always reflects current class, not previous one' },
      { tag: 'Fixed', text: 'War quotation premium auto-calculates from insured value and rate' },
      { tag: 'Fixed', text: 'Survey defect due dates can now be cleared' },
      { tag: 'Fixed', text: 'Export date always appears in quotation documents' }
    ]
  },
  {
    version: '7.0.0',
    date: 'March 2026',
    items: [
      {
        tag: 'New',
        text: 'Policy System — 6-step conversion wizard, DOCX exports (policy, debit/credit advice, blue cards), revisions with cancel & replace'
      },
      {
        tag: 'New',
        text: 'Policy renewal with change highlighting — differences shown in red text in exported documents'
      },
      {
        tag: 'New',
        text: 'Notification system — personal notifications, notification groups, daily alert scheduler, threaded note replies, @mentions'
      },
      {
        tag: 'New',
        text: 'Customizable dashboard — 12 widgets including deadline calendar, quotation pipeline, quick actions, fleet overview'
      },
      {
        tag: 'New',
        text: 'Global search (Ctrl+K) — search across vessels, entities, quotations, and policies'
      },
      {
        tag: 'New',
        text: 'Report Builder — 9 data sources with column/filter/group selection, chart view, save/share templates'
      },
      {
        tag: 'New',
        text: 'Custom validation rules — create data quality rules in Compliance Center with configurable conditions'
      },
      {
        tag: 'New',
        text: 'Document templates — rich text with placeholder auto-fill, generate DOCX or copy text'
      },
      {
        tag: 'New',
        text: 'QuickBooks Excel export — 64-column accounting format with deductible encoding'
      },
      {
        tag: 'New',
        text: 'Vessel timeline, comparison, per-vessel hull clauses, rebuilt year tracking'
      },
      {
        tag: 'Improved',
        text: 'Table row density toggle, column preferences on all tables, bulk operations, right-click menu'
      },
      {
        tag: 'Improved',
        text: 'Flag states — ratification tracking, maritime authority, ports of registry, display names'
      },
      {
        tag: 'Improved',
        text: 'Unified renewals page with KPI cards, premium column, days-until-expiry coloring'
      },
      { tag: 'Fixed', text: 'Various bug fixes and performance improvements across all modules' }
    ]
  },
  {
    version: '6.5.0',
    date: 'March 2026',
    items: [
      {
        tag: 'New',
        text: 'Policy System — convert quotations to policies with 6-step wizard, DOCX export, debit/credit advice, and blue card certificates'
      },
      {
        tag: 'New',
        text: 'Blue Card Management — issue, reissue, edit BBC/WRC/MLC certificates with flag ratification checks and cancel & replace'
      },
      {
        tag: 'New',
        text: 'Policy Renewals — create renewal quotation from expiring policy with change highlighting in red'
      },
      {
        tag: 'New',
        text: 'Notification System — personal notifications for note replies, @mentions, workflow transitions, and policy conversions'
      },
      {
        tag: 'New',
        text: 'Threaded Note Replies — reply to notes with indented threads, @mention users with autocomplete'
      },
      {
        tag: 'New',
        text: 'QuickBooks Excel Export — 64-column accounting format with deductible encoding and exchange rates'
      },
      {
        tag: 'New',
        text: 'Policy Settings — dedicated settings page with per-type opening clause, closing text, and document configuration'
      },
      {
        tag: 'Improved',
        text: 'Flag State Directory — redesigned with ratification tracking, maritime authority, and ports of registry'
      }
    ]
  },
  {
    version: '6.4.3',
    date: 'March 2026',
    items: [
      {
        tag: 'Fixed',
        text: 'Hull conditions export now filtered by selected clause — no more conditions from other clauses'
      },
      {
        tag: 'Fixed',
        text: 'Additional clauses in both P&I alternatives correctly appear in "Applicable to both" section'
      },
      {
        tag: 'Fixed',
        text: 'DDQ countries sorted alphabetically, non-refundable text stripped of HTML tags'
      },
      {
        tag: 'Fixed',
        text: 'Hull premium spacing — removed extra empty lines between Technical and Payable'
      },
      {
        tag: 'Improved',
        text: 'NCB/UPCC editors larger (120px), template selector always visible with helpful empty state'
      },
      {
        tag: 'New',
        text: 'Document status left borders — expired (red), expiring soon (amber), missing (red) in both table and card views'
      },
      {
        tag: 'Improved',
        text: 'RichTextEditor sharper rendering — fixed font stack, antialiased smoothing, consistent borders'
      },
      {
        tag: 'New',
        text: 'Tab instructions added to Exclusions, Deductibles, Subjectivities, Survey Warranties, Information'
      }
    ]
  },
  {
    version: '6.3.1',
    date: 'March 2026',
    items: [
      {
        tag: 'Fixed',
        text: 'RBAC enforcement across 14 components — write actions now properly gated by permissions'
      },
      {
        tag: 'Improved',
        text: 'Activity log — 18 additional handlers, name resolution instead of UUIDs, retention setting'
      },
      {
        tag: 'Improved',
        text: 'Activity log table — distinct module/action pill colors, professional design'
      },
      {
        tag: 'Improved',
        text: 'Quotation Settings — section descriptions, consistent styling, glass-card Standard Texts'
      },
      { tag: 'Fixed', text: 'P&I date resolution for annual documents with multi-policy picker' },
      { tag: 'New', text: 'NumberInput component with automatic thousand separator formatting' },
      {
        tag: 'Fixed',
        text: '19 hardcoded danger colors replaced with var(--danger) across 7 components'
      },
      { tag: 'Fixed', text: 'Removed 8 debug console.log statements' }
    ]
  },
  {
    version: '6.3.0',
    date: 'March 2026',
    items: [
      {
        tag: 'New',
        text: 'Activity Log — centralized audit trail for all system actions with filters, colored badges, and pagination'
      },
      {
        tag: 'New',
        text: 'Email Template System — create templates with 16 placeholders, category tabs, and copy to clipboard'
      },
      {
        tag: 'New',
        text: 'Database Backup & Restore — one-click backup to JSON and restore from Admin Panel'
      },
      {
        tag: 'New',
        text: 'Customer Portfolio PDF — per-customer summary with vessels, policy coverage, compliance, and open warranties'
      },
      {
        tag: 'New',
        text: 'Renewal Pipeline Report — upcoming renewals with premium amounts, KPI cards, sortable table, and Excel export'
      },
      {
        tag: 'New',
        text: 'Dashboard Data Quality Alerts — flags vessels without customers, entities missing contact info'
      },
      {
        tag: 'New',
        text: 'Selective Vessel Export — choose which vessels to include in ZIP exports'
      },
      { tag: 'Improved', text: 'Performance — 10 heavy components lazy-loaded for faster startup' },
      {
        tag: 'Improved',
        text: 'RBAC — new permissions for email templates, backup/restore, activity log, and analytics presets'
      },
      {
        tag: 'Improved',
        text: 'Activity logging across 18 operations with entity names and change details'
      }
    ]
  },
  {
    version: '6.2.0',
    date: 'March 2026',
    items: [
      {
        tag: 'New',
        text: 'Role-Based Access Control (RBAC) — create custom user groups with granular permissions across all modules'
      },
      {
        tag: 'New',
        text: 'User Groups — assign users to multiple groups with per-user permission overrides'
      },
      {
        tag: 'New',
        text: 'UI enforces permissions — sidebar items, buttons, and pages hidden based on user access'
      },
      {
        tag: 'New',
        text: 'Fleet Analytics redesign — professional dashboard with advanced filters, KPI cards, distribution tables, and bracket analysis'
      },
      {
        tag: 'New',
        text: 'Analytics filter presets — save and load your favorite filter combinations'
      },
      {
        tag: 'New',
        text: 'Analytics export — PDF report with branded header and Excel workbook with 8 sheets'
      },
      {
        tag: 'Improved',
        text: 'User Management redesigned with card layout showing groups, permissions count, and version indicators'
      }
    ]
  },
  {
    version: '6.0.0',
    date: 'March 2026',
    items: [
      {
        tag: 'New',
        text: 'Quotation Builder — create P&I, Hull, War Risk, FD&D, Loss of Hire, and Cargo quotations with a full tabbed editor'
      },
      {
        tag: 'New',
        text: 'P&I Conditions: clause presets (Full Cover, Restricted, etc.), warranties with sets and bulk import, deductibles, exclusions, and limits of liability'
      },
      {
        tag: 'New',
        text: 'Hull Conditions: agreed value, hull clause selection, configurable conditions, and Increased Value (IV) support'
      },
      {
        tag: 'New',
        text: 'Alternatives: create multiple coverage options per quotation — each with its own conditions, warranties, deductibles, exclusions, and premium'
      },
      {
        tag: 'New',
        text: 'Premium Management: per-vessel and per-alternative premiums, NCB/UPCC discounts, instalment schedules, and non-refundable options'
      },
      {
        tag: 'New',
        text: 'Revisions & Duplication: revise sent quotations with version tracking, or duplicate to quickly create similar quotations'
      },
      {
        tag: 'New',
        text: 'Export quotations to PDF and Word (DOCX) with professional formatting and configurable section ordering'
      },
      {
        tag: 'New',
        text: 'Quotation Settings: manage clause presets, warranty sets, deductible templates, trading warranty templates, section text defaults, and more'
      },
      {
        tag: 'New',
        text: 'Entity addresses: add multiple addresses per entity and assign per vessel role directly from the vessel page'
      },
      {
        tag: 'New',
        text: 'Premium theme: a sophisticated burgundy-accented dark theme alongside Dark and Light'
      },
      { tag: 'Improved', text: 'All dates unified to dd/mm/yyyy format across the entire app' },
      {
        tag: 'Improved',
        text: 'Dynamic Address Book: searchable flag state dropdown and new "All" export option'
      },
      { tag: 'Improved', text: 'Search added to policy renewals page' }
    ]
  },
  {
    version: '5.4.1',
    date: 'March 2026',
    items: [
      {
        tag: 'Fixed',
        text: 'Annual documents now correctly read the P&I policy expiry from active dynamic policies instead of showing "No P&I policy expiry set"'
      },
      {
        tag: 'Fixed',
        text: 'Editing vessel details no longer creates false audit log entries for Gross Tonnage (e.g. "4737.00 → 4737")'
      },
      {
        tag: 'Fixed',
        text: 'Classification society combo now correctly pre-selects the saved value when opening a vessel in edit mode'
      },
      {
        tag: 'Improved',
        text: 'Address book redesigned with a two-panel layout — sticky filter sidebar with collapsible sections and a clean results card with icon-prefixed contact cells'
      }
    ]
  },
  {
    version: '5.4.0',
    date: 'March 2026',
    items: [
      {
        tag: 'Improved',
        text: 'Fleet Analytics redesigned: professional KPI cards, column histogram charts for age and tonnage, OFAC status pill badges, and percentage annotations on all charts'
      },
      {
        tag: 'New',
        text: 'War Breach Calculator: save records to history with full calculation detail view'
      },
      { tag: 'New', text: 'Export to Excel and Copy for Email from saved War Breach records' },
      {
        tag: 'New',
        text: 'Entity Directory: Find Duplicates button detects near-matching entity names'
      },
      { tag: 'New', text: 'Open file location button on all vessel documents and entity files' },
      {
        tag: 'Improved',
        text: 'Fleet view redesigned with sortable columns and enhanced slide-in panel'
      }
    ]
  }
]

/** The entry shown for the installed version: its newest (an update entry, if any) */
export function currentWhatsNew(appVersion: string): WhatsNewEntry | undefined {
  return WHATS_NEW.find((e) => e.version === appVersion)
}

/** Per user: the current entry was shown (a new update entry shows again) */
export function whatsNewSeenKey(appVersion: string, userId: string): string {
  const update = currentWhatsNew(appVersion)?.update
  return `whatsNew_seen_v${appVersion}${update ? `_${update}` : ''}_u${userId}`
}
