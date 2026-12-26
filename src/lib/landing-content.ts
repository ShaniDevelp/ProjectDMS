/** All the copy of the public landing page (/welcome). Edit text and prices here, not in the page. */

export type Plan = {
  key: "starter" | "growth" | "scale";
  name: string;
  price: string;
  per: string;
  blurb: string;
  cta: string;
  href: string;
  featured?: boolean;
  items: string[];
};

export const PLANS: Plan[] = [
  {
    key: "starter",
    name: "Starter",
    price: "4,999",
    per: "per month",
    blurb: "One owner, one counter, one godown. Retire the registers and the expiry diary.",
    cta: "Start free",
    href: "/signup",
    items: [
      "Up to 5 logins",
      "Unlimited warehouses and pharmacies",
      "Orders, invoices, returns and receipts",
      "Purchase orders, goods receipts, supplier bills",
      "Batch and expiry stock, first expiry out", "Free goods from companies, tracked and reported",
      "Customer khata and receivables aging",
      "Dashboard and core reports",
    ],
  },
  {
    key: "growth",
    name: "Pro",
    price: "7,999",
    per: "per month",
    blurb: "Salesmen on the road, riders on the bikes, you in control.",
    cta: "Start free",
    href: "/signup",
    featured: true,
    items: [
      "Up to 20 logins, unlimited warehouses and pharmacies",
      "Everything in Starter",
      "Orders taken at the pharmacy counter by your salesmen",
      "Live delivery board with cash handover",
      "Van loading and stock transfers",
      "Reorder list and short-stock view",
      "Tax report, custom fields, invoice layouts",
    ],
  },
  {
    key: "scale",
    name: "Scale",
    price: "Custom",
    per: "talk to us",
    blurb: "Several godowns, large teams, onboarding done with you.",
    cta: "Talk to us",
    href: "/signup",
    items: [
      "Unlimited logins, warehouses and pharmacies",
      "Everything in Pro",
      "Import from your registers and Excel",
      "Onboarding and staff training",
      "Priority support on WhatsApp",
    ],
  },
];

export const HERO_FACTS = [
  { k: "Orders", v: "Checked against credit before they leave" },
  { k: "Stock", v: "Batches that go out first-expiry-first" },
  { k: "Books", v: "Ledgers that are never edited, only reversed" },
];

export const TICKER = [
  "Batch-wise stock with expiry",
  "Shortest expiry goes out first",
  "Free goods from companies, tracked",
  "Orders checked against credit",
  "Pharmacy khata that updates itself",
  "Orders from the field, live in your office",
  "Live delivery board",
  "Receipts clear the oldest bill",
  "Ledgers never edited, only reversed",
  "Start free, no card needed",
];

export const WHY = [
  { icon: "book", title: "Books that never drift", text: "Stock and party ledgers are append-only, down to the batch. Cancel a document and reversing rows are added, so the trail stays whole." },
  { icon: "shield", title: "Your business, kept apart", text: "Every distributor is separate, and the database itself keeps one business's rows away from another's." },
  { icon: "users", title: "Roles that hold", text: "Salesmen see only their own pharmacies and orders and cannot change prices. A disabled login is signed out everywhere." },
];

export const STATS = [
  { figure: "100", unit: "%", label: "of ledger rows kept, never edited" },
  { figure: "0", unit: "", label: "rows shared between businesses" },
  { figure: "72", unit: "h", label: "single-use invite links for staff" },
  { figure: "5", unit: "", label: "wrong tries before a login locks" },
];

export const STATEMENT =
  "Most distributors run on registers, WhatsApp and memory. That holds until the business outgrows any one person's head. Bayyan keeps every order, carton and rupee in a single set of books, so what the godown says, what the salesman sold and what the shop owes always agree.";

export const DAY = [
  {
    no: "01",
    label: "Order",
    title: "Taken where the sale happens.",
    text: "The salesman picks the pharmacy, adds medicines in cartons and packs, and sends. A pharmacy that asked for a particular batch gets that batch. It reaches your office confirmed, at the prices you set.",
  },
  {
    no: "02",
    label: "Credit",
    title: "Checked before it leaves the office.",
    text: "An order stops when the pharmacy would pass its credit limit, or has any bill overdue. You see exactly which, and decide.",
  },
  {
    no: "03",
    label: "Stock",
    title: "The shortest expiry goes out first.",
    text: "The invoice delivers stock and bills in one step, drawing from the batch closest to its date. Nothing ages quietly at the back.",
  },
  {
    no: "04",
    label: "Delivery",
    title: "Settled by the rider at the door.",
    text: "Delivered or not, what came back and why, and the cash received. The invoice and the receipt are made for you.",
  },
  {
    no: "05",
    label: "Khata",
    title: "The pharmacy's account updates itself.",
    text: "Receipts clear the oldest bill first. Statement, aging and balance are current the moment the cash is recorded.",
  },
];

export const CAPABILITIES = [
  { title: "Sales orders", text: "Cartons and pieces, your price lists, orders confirmed at once and notified to the office." },
  { title: "Credit control", text: "A limit per pharmacy. Orders hold when one is over it or has an overdue bill." },
  { title: "Batches and expiry", text: "Stock moves by batch with its expiry. Shortest expiry goes out first, a pharmacy can ask for a specific batch, and every invoice line records the batches it came from." },
  { title: "Customer khata", text: "Statement, balance and aging for every pharmacy and hospital account. Payments settle the oldest bill first." },
  { title: "Purchasing", text: "Purchase order, goods receipt, supplier bill and payment, with discounts and free goods. Know what you owe each company and what bonus stock came with it." },
  { title: "Deliveries", text: "Assign orders to riders, watch the route live, collect returns with reasons and cash at the door." },
  { title: "Van loading and transfers", text: "Load the van in the morning, move stock between godowns, adjust it with a recorded reason." },
  { title: "Reorder", text: "A short-stock view with each item's supplier, so one look shows what to order and from whom." },
  { title: "Reports", text: "Sales by salesman, receivables aging, stock balance and ledger, tax report. Choose a period and read." },
  { title: "Documents and access", text: "Your own fields on documents, your own invoice layout, and roles that decide who sees what." },
];

export const ROLES = [
  {
    key: "owner",
    who: "The owner",
    title: "The whole business on one screen.",
    text: "Sales, receivables and cash in the market, with the team on the road. Every bill, receipt and stock movement is recorded and traceable.",
    points: ["Dashboard of sales, receivables and cash", "Credit limits that hold", "Reports for every question you ask the accountant"],
  },
  {
    key: "rep",
    who: "The salesman",
    title: "The order, taken at the pharmacy counter.",
    text: "Each salesman sees only the pharmacies assigned to them, by area, with quantities in cartons and packs and prices they cannot change. You are notified of every order as it is sent.",
    points: ["Only their own pharmacies and orders", "Prices stay under your control"],
  },
  {
    key: "rider",
    who: "The rider",
    title: "Deliver, collect, hand over.",
    text: "Stops are assigned from the office. The rider marks each one, records returns and the cash taken, and you watch every route live.",
    points: ["Returns with reasons", "Cash recorded at the door"],
  },
];

export const PRINCIPLES = [
  { figure: "100", unit: "%", title: "Append-only ledgers", text: "Stock and party ledger rows are never edited or deleted. Cancelling a document adds reversing rows, so the trail stays whole." },
  { figure: "0", unit: "", title: "Rows shared between businesses", text: "Every distributor is a separate business, and the database itself keeps one's rows from another's." },
  { figure: "72", unit: "h", title: "One-time invite links", text: "Staff set their own passwords from a single-use link. You never see or choose them." },
  { figure: "5", unit: "", title: "Tries before a login locks", text: "Wrong passwords lock the login for 15 minutes. A disabled login is signed out everywhere at once." },
];

export const STEPS = [
  { title: "Create your account", text: "Name your business. You are the admin from the first minute." },
  { title: "Add medicines, pharmacies and opening stock", text: "Medicines with their batches and expiry, pharmacies grouped by area, stock as it stands today." },
  { title: "Invite your team", text: "Send each salesman and rider a one-time link on WhatsApp." },
  { title: "Run the day", text: "Orders arrive, riders deliver, cash comes back and the khata keeps itself." },
];

export const FAQ = [
  {
    q: "What is Bayyan?",
    a: "Bayyan is distribution management software for pharmaceutical distributors. It handles buying, stock with batches and expiry, selling on credit, the customer khata, salesmen, deliveries and reports, in one system.",
  },
  {
    q: "Who is it built for?",
    a: "Pharma distributors who buy from companies and sell to pharmacies, medical stores and hospitals, often on credit, and run salesmen and delivery riders. If batches, expiry and udhaar still live in registers or a spreadsheet, it is built for you.",
  },
  {
    q: "What do my salesmen and riders need?",
    a: "Just a phone with a browser. Each person signs in with their own login and sees only what their role allows.",
  },
  {
    q: "Can it stop us giving too much credit?",
    a: "Yes. Set a limit per pharmacy. An order is blocked when it would go over the limit, or when it has any overdue bill.",
  },
  {
    q: "How does it handle expiry dates?",
    a: "Stock is tracked by batch with its expiry. Sales draw from the batch that expires first, and the stock reports show what is close to its date.",
  },
  {
    q: "Is my data separate from other distributors?",
    a: "Yes. Each distributor is a separate business inside the system, and the database itself keeps one business's rows away from another's. Passwords are stored hashed, and logins lock after repeated wrong tries.",
  },
  {
    q: "Can I see which batch went to which pharmacy?",
    a: "Yes. Every invoice line records the batches it was delivered from, and stock moves are kept per batch in the ledger. A pharmacy can also ask for a specific batch on its order.",
  },
  {
    q: "Does it handle free goods from companies?",
    a: "Yes. Bonus stock that comes with a purchase is recorded with it, and the free goods report shows what arrived by company and by medicine, and what is still to come.",
  },
  {
    q: "Can I try it before paying?",
    a: "Yes. Create an account and use it. See everything before you choose a plan.",
  },
  {
    q: "Is there an Urdu version?",
    a: "The interface is in English today. Medicine names, pharmacy names and notes can be written in any language you type.",
  },
];

export const SITE = {
  name: "Bayyan",
  title: "Bayyan | Distribution Management Software for Pharma Distributors in Pakistan",
  description:
    "One set of books for your pharma distribution business: orders with credit control, batch and expiry stock, customer khata, salesmen and riders on the road, and reports. Start free.",
};
