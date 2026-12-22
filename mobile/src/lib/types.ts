export type Role = "salesperson" | "delivery";
export type Tone = "gray" | "blue" | "amber" | "green" | "red";
export type Badge = { label: string; tone: Tone };

export type Me = { id: number; name: string; email: string; role: Role; roles: string[]; business: string };

export type Dashboard = {
  today: string;
  bookedToday: number;
  ordersToday: number;
  bookedMonth: number;
  ordersMonth: number;
  bookedLastMtd: number;
  billedMonth: number;
  collectedMonth: number;
  toDeliver: number;
  toDeliverAmt: number;
  shops: number;
  shopsOrdered: number;
  owed: number;
  overdue: { id: number; no: string; customerId: number; customer: string; days: number; open: number }[];
  recent: { id: number; no: string; date: string; party: string; total: number; badge: Badge }[];
  topItems: { id: number; name: string; total: number; qty: number; ppc: number }[];
};

export type OrderRow = { id: number; no: string; date: string; party: string; customerId: number; total: number; badge: Badge; filter: "pending" | "delivered" | "cancelled" };

export type Order = {
  id: number;
  no: string;
  date: string;
  status: string;
  total: number;
  remarks: string | null;
  customer: string;
  phone: string | null;
  badge: Badge;
  lines: { id: number; item: string; code: string; ppc: number; qty: number; invoiced: number; rate: number; amount: number }[];
  bills: { id: number; no: string; date: string; total: number; open: number }[];
};

export type Shop = {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  territory: string | null;
  creditLimit: number | null;
  blocked: boolean;
  balance: number;
  overdue: number;
  lastOrder: string | null;
  monthBooked: number;
};
export type Area = { id: number; name: string; parentId: number | null };

export type OrderOptions = {
  shops: { id: number; name: string; creditLimit: number | null; balance: number; awhPct: number }[];
  items: { id: number; name: string; code: string; genericName: string | null; pcsPerCarton: number; rate: number; taxPct: number }[];
  warehouses: { id: number; name: string; kind: string }[];
  stock: { itemId: number; warehouseId: number; qty: number }[];
  /** Order line columns as the admin set them up on the website (label, shown or not). */
  columns: { key: string; label: string; show: boolean }[];
  customerTypes: string[];
};

export type Stop = {
  id: number;
  kind: "order" | "invoice";
  status: "assigned" | "out" | "delivered" | "partial" | "failed" | "cancelled";
  soNo: string | null;
  customer: string;
  address: string | null;
  phone: string | null;
  territory: string | null;
  items: number;
  pieces: number;
  amount: number;
  collected: number;
  invoiceNo: string | null;
  completedAt: string | null;
};
export type Stops = { open: Stop[]; done: Stop[]; started: boolean; collectedToday: number; toCollect: number };
export type StopDetail = Stop & {
  note: string | null;
  remarks: string | null;
  owner: string | null;
  warehouse: string;
  balance: number | null;
  lines: { id: number; item: string; code: string; ppc: number; planned: number; delivered: number; rate: number; reason: string | null }[];
};

export type Notice = { id: number; at: string; title: string; body: string | null; href: string | null; read: boolean };
