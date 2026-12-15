import {
  LayoutDashboard,
  ShoppingBag,
  ShoppingCart,
  Users,
  ClipboardList,
  FileText,
  // FileSpreadsheet, (Estimation menu entry commented out below)
  BookOpen,
  ArrowLeftRight,
  Repeat,
  Bookmark,
  Settings,
  Wrench,
  Footprints,
  UserCheck,
  BarChart3,
  UserX,
  Ticket,
  MessageSquareHeart,
  Truck,
  Target,
  PhoneCall,
  Workflow,
  ListChecks,
} from 'lucide-react';

export const NAV_ITEMS = [
  { label: 'Dashboard',    href: '/dashboard',    icon: LayoutDashboard },
  { label: 'Catalog',      href: '/catalog',      icon: ShoppingBag     },
  { label: 'Cart',         href: '/cart',         icon: ShoppingCart    },
  { label: 'Orders',       href: '/orders',       icon: ClipboardList   },
  // { label: 'Order Fulfilment', href: '/fulfilment', icon: PackageCheck },
  { label: 'Invoices',     href: '/invoices',     icon: FileText        },
  // { label: 'Reservations', href: '/reservations', icon: Bookmark        },
  { label: 'Transactions', href: '/transactions', icon: ArrowLeftRight  },
  { label: 'Repair',       href: '/repair',       icon: Wrench          },
  { label: 'Transfers',    href: '/transfers',    icon: Repeat          },
  // { label: 'Branch Transfer', href: '/branch-transfer', icon: Truck     },
  // Estimation module commented out (2026-12-15) — not used much currently; see app/(pos)/estimation/page.jsx.
  // { label: 'Estimation',   href: '/estimation',   icon: FileSpreadsheet },
  { label: 'Ticketing',    href: '/ticketing',    icon: Ticket          },
  { label: 'Workflow Orders', href: '/workflow-orders', icon: Workflow },

  // { label: 'Customers',    href: '/customers',    icon: Users           },
  { label: 'Schemes',      href: '/schemes',      icon: BookOpen        },
  { label: 'Walk-ins',     href: '/walkins',      icon: Footprints      },
  { label: 'Buyers',       href: '/buyers',       icon: UserCheck       },
  { label: 'Non-Buyers',   href: '/non-buyers',   icon: UserX           },
  { label: 'HQ Follow-ups', href: '/hq-follow-ups', icon: ListChecks, onlyWithHqLists: true },
  { label: 'Voice of Lucira', href: '/voc',     icon: MessageSquareHeart },
  { label: 'Frejun Calls', href: '/frejun',       icon: PhoneCall       },
  { label: 'Reports',      href: '/reports',      icon: BarChart3       },
  { label: 'CRM Deals',    href: '/deals',        icon: Target },
];

export const BOTTOM_ITEMS = [
  { label: 'Settings', href: '/settings', icon: Settings },
];
