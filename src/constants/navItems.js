import {
  LayoutDashboard,
  HandCoins,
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
  MessageSquareWarning,
  Receipt,
  Undo2,
  Gem,
  Contact,
  Megaphone,
} from 'lucide-react';

// The sidebar shows these groups as accordions (a group of one item is a plain link). NAV_ITEMS below is the same
// list flattened, used for page titles in the header.
export const NAV_GROUPS = [
  { label: 'Dashboard', items: [{ label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard }] },
  {
    label: 'Sales', icon: Receipt, items: [
      { label: 'Catalog',      href: '/catalog',      icon: ShoppingBag     },
      { label: 'Cart',         href: '/cart',         icon: ShoppingCart    },
      { label: 'Orders',       href: '/orders',       icon: ClipboardList   },
      // { label: 'Order Fulfilment', href: '/fulfilment', icon: PackageCheck },
      { label: 'Invoices',     href: '/invoices',     icon: FileText        },
      { label: 'Schemes',      href: '/schemes',      icon: BookOpen        },
      // { label: 'Reservations', href: '/reservations', icon: Bookmark        },
    ],
  },
  {
    label: 'After-sales', icon: Undo2, items: [
      { label: 'Transactions', href: '/transactions', icon: ArrowLeftRight  },
      { label: 'Repair',       href: '/repair',       icon: Wrench          },
      { label: 'Transfers',    href: '/transfers',    icon: Repeat          },
      // { label: 'Branch Transfer', href: '/branch-transfer', icon: Truck     },
    ],
  },
  // Estimation module commented out (2026-12-15) — not used much currently; see app/(pos)/estimation/page.jsx.
  // { label: 'Estimation',   href: '/estimation',   icon: FileSpreadsheet },
  { label: 'Ticketing',    items: [{ label: 'Ticketing',    href: '/ticketing',       icon: Ticket   }] },
  { label: 'Order Status', items: [{ label: 'Order Status', href: '/workflow-orders', icon: Workflow }] },
  {
    label: 'Customers', icon: Contact, items: [
      // { label: 'Customers',    href: '/customers',    icon: Users           },
      { label: 'Walk-ins',      href: '/walkins',       icon: Footprints },
      { label: 'Buyers',        href: '/buyers',        icon: UserCheck  },
      { label: 'Non-Buyers',    href: '/non-buyers',    icon: UserX      },
      { label: 'HQ Follow-ups', href: '/hq-follow-ups', icon: ListChecks, onlyWithHqLists: true },
    ],
  },
  {
    label: 'Engagement', icon: Megaphone, items: [
      { label: 'Voice of Lucira', href: '/voc',    icon: MessageSquareHeart },
      { label: 'Loss of Sale',    href: '/loss-of-sale', icon: HandCoins  },
      { label: 'Frejun Calls',    href: '/frejun', icon: PhoneCall          },
      { label: 'CRM Deals',       href: '/deals',  icon: Target             },
    ],
  },
  { label: 'Reports',  items: [{ label: 'Reports',  href: '/reports',  icon: BarChart3 }] },
  { label: 'Feedback', items: [{ label: 'Feedback', href: '/feedback', icon: MessageSquareWarning }] },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export const BOTTOM_ITEMS = [
  { label: 'Settings', href: '/settings', icon: Settings },
];
