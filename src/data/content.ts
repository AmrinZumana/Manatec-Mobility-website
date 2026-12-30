export type UserRole = 'owner' | 'manager' | 'employee';
// Note: 'employee' is a business record role only — employees have no login access.
// Only 'owner' and 'manager' are authenticated application roles.

export interface RoleDefinition {
  id: UserRole;
  rank: number;
  label: string;
  summary: string;
  permissions: string[];
  canManageRoles: UserRole[];
}

export const ROLE_HIERARCHY: RoleDefinition[] = [
  {
    id: 'owner',
    rank: 3,
    label: 'Owner',
    summary: 'Full organisation control, billing, manager contacts, and fleet governance.',
    permissions: [
      'Manage organisation settings & policies',
      'Create & manage Manager and Employee accounts',
      'Manage Fleet Owner Manager Contact Details',
      'Full read/write access to vehicles, alerts, and reports',
    ],
    canManageRoles: ['manager', 'employee'],
  },
  {
    id: 'manager',
    rank: 2,
    label: 'Manager',
    summary: 'Operational fleet control with authority over Employee access.',
    permissions: [
      'Create & manage Employee accounts',
      'Manage assigned vehicles, geo-fences, and thresholds',
      'Acknowledge alerts and export fleet reports',
    ],
    canManageRoles: ['employee'],
  },
  {
    id: 'employee',
    rank: 1,
    label: 'Employee',
    summary: 'Day-to-day monitoring and alert acknowledgement for assigned vehicles.',
    permissions: [
      'View assigned vehicles and TyreMate TPMS readings',
      'Acknowledge operational alerts',
    ],
    canManageRoles: [],
  },
];

export const BRAND = {
  name: 'Manatec Mobility',
  tagline: 'Gain Complete Control of Your Fleet.',
  subtitle:
    'Smarter Visibility. Safer Journeys. Better Fleet Decisions.',
  supportingText:
    'Monitor, manage and optimise your vehicles with TyreMate – Manatec\'s intelligent fleet management system.',
  heroTruck: '/assets/hero-truck-lineart.png',
  loginBg: '/assets/login-vehicle-bg.png',
  logo: '/assets/logo_white.png',
  ctaImage: '/assets/tyre-bg.jpg',
  featuresImage: '/assets/benefits.jpg',
  googlePlayBadge: '/assets/gplay.png',
  googlePlayUrl:
    'https://play.google.com/store/apps/details?id=com.manatec.tpmsdisplay&hl=en-GB',
  heroVideoUrl: 'https://www.youtube.com/watch?v=NKSeMiOzQ-I',
  heroVideoEmbedUrl: 'https://www.youtube.com/embed/NKSeMiOzQ-I?autoplay=1&rel=0',
  mapEmbedUrl:
    'https://maps.google.com/maps?q=manatec%20electronics%20puducherry%2Cindia&t=&z=13&ie=UTF8&iwloc=&output=embed',
  contact: {
    location:
      'C-22 & 23, Industrial Estate, Thattanchavady, Puducherry – 605 009, India.',
    email: 'tpmstyremate@gmail.com',
    phones: ['+91 413 2232900', '+91 73589 18444'],
  },
  socials: [
    { label: 'Twitter', href: 'https://twitter.com/TyremateT' },
    { label: 'Facebook', href: 'https://www.facebook.com/tyremate.tpms.31/' },
    {
      label: 'Instagram',
      href: 'https://www.instagram.com/tyrematetpms/?igshid=1havlq37se2l',
    },
    {
      label: 'YouTube',
      href: 'https://www.youtube.com/channel/UCHY0CilMXuNnQasAHzTeqbQ',
    },
    {
      label: 'LinkedIn',
      href: 'https://www.linkedin.com/in/tyremate-tpms-52ab09193/',
    },
  ],
};

export const ABOUT = {
  intro:
    'Manatec Electronics Pvt. Ltd is an ISO certified company engaged in manufacture, supply and export of automobile service station equipments viz., computerized wheel aligners, wheel balancers, tyre changers, two post lifts, pollution checking equipments, automatic tyre inflators etc. Manatec is the first company in Asia to manufacture computerised wheel aligners and wheel balancers. Manatec has an in-house R&D, recognised by Govt of India. All the products manufactured are designed and developed by the in-house R&D. The R&D team comprises of highly qualified professionals.',
  points: [
    {
      title: 'Nationwide Network',
      text: 'The company has widespread sales and service network in India having branch offices in Chennai, Mumbai, Kolkata, New Delhi, Guwahati and Bangalore.',
      image: '/assets/about/network-coverage.svg',
      fallback: '/assets/about/network.png',
      alt: 'Stylised map of India showing Manatec nationwide sales and service network routes',
    },
    {
      title: 'Global Export Footprint',
      text: "Manatec's products are highly appreciated in overseas markets for sustained quality. Products are exported to Brazil, Colombia, Ghana, Nigeria, Zambia, Kenya, Egypt, Oman, U.A.E, Bahrain, Saudi Arabia, Mauritius, Sri Lanka, Bangladesh, Indonesia, New Zealand etc.",
      image: '/assets/about/exports.jpg',
      fallback: '/assets/about/exports.png',
      alt: 'Manatec team receiving innovation award at Automechanika international trade show',
    },
    {
      title: 'Export Excellence Awards',
      text: 'The company has won many awards for excellence in business, including the Star Performer Regional Award for Export Excellence consecutively for 2006-07 & 2007-08 from EEPC INDIA.',
      image: '/assets/about/awards.jpg',
      fallback: '/assets/about/awards.png',
      alt: 'Manatec receiving EEPC India Star Performer Regional Award for Export Excellence',
    },
    {
      title: 'OEM & Tyre Approvals',
      text: 'The products are approved by major vehicle & tyre manufacturers in India viz., Maruti, Tata Motors, Hyundai, Ford, Mahindra, Skoda, Eicher, Hindustan Motors, Nissan, Apollo, JK Tyres, Ceat, Bridgestone, Goodyear, Reliance, Essar, HPCL, BPCL, IOCL, Elf Gas etc.',
      image: '/assets/about/approvals.jpg',
      fallback: '/assets/about/approvals.png',
      alt: 'OEM approvals grid showing Manatec approvals from Maruti, Ford, Hyundai, Tata, Apollo, JK Tyres, Bridgestone, CEAT and more',
    },
  ],
};

export interface ServiceItem {
  id: string;
  title: string;
  description: string;
  image: string;
  alt: string;
}

export const SERVICES: ServiceItem[] = [
  {
    id: 'live-tracking',
    title: 'Live Tracking',
    description:
      'Track and monitor all your fleet assets effortlessly using a live map. Powerful auto-position feature updates your fleet as they move in real-time with heading changes.',
    image: '/assets/services/live-tracking-gen.jpg',
    alt: 'Live fleet tracking map with real-time vehicle route and GPS signal — Manatec Mobility',
  },
  {
    id: 'tpms',
    title: 'Tyre Pressure Monitoring System (TPMS)',
    description:
      'Tyre Pressure Monitoring System keeps in check the pressure and temperature levels of each and every tyre in your fleet.',
    image: '/assets/services/tpms-gen.jpg',
    alt: 'Tyre pressure monitoring sensor transmitting pressure and temperature readings from a commercial vehicle wheel — Manatec TyreMate TPMS',
  },
  {
    id: 'real-time-alerts',
    title: 'Real-Time Alerts',
    description:
      'Stay on top of your fleet without constant monitoring. Be alerted round the clock through email or text messages for any deviations in fleet activity.',
    image: '/assets/services/alerts.jpg',
    alt: 'Fleet manager reviewing real-time alerts on mobile device — Manatec Mobility',
  },
  {
    id: 'geo-fencing',
    title: 'Geo-Fencing',
    description:
      'Create virtual perimeters anywhere on the map and get alerted for any activity associated with that landmark.',
    image: '/assets/services/geofencing-gen.jpg',
    alt: 'Geo-fence virtual perimeter zones drawn on a fleet tracking map — Manatec Mobility',
  },
  {
    id: 'speed-monitoring',
    title: 'Vehicle Speed Monitoring',
    description:
      'Effectively monitor how fast your fleet vehicles are driven. Enhance safety and reduce fuel consumption by spotting over-speeding drivers.',
    image: '/assets/services/speed-monitoring-gen.jpg',
    alt: 'Vehicle speedometer dial with needle showing monitored fleet speed — Manatec Mobility',
  },
  {
    id: 'fleet-data',
    title: 'Fleet Data Management',
    description:
      'Manage and analyze entire fleet data with a single web portal.',
    image: '/assets/services/fleet-data.jpg',
    alt: 'Fleet data analytics dashboard on computer — Manatec Mobility Fleet Data Management',
  },
];

// Vehicle collection for the hero LiquidDrag image-only gallery.
// 6 of 7 generated transparent PNGs are live. Asset 7 (vehicle-excavator.png)
// hit HTTP 429 RESOURCE_EXHAUSTED on the image model and can be added here once available.
export const VEHICLE_GALLERY = [
  {
    src: '/assets/vehicles/vehicle-two-wheeler.png',
    alt: 'Two-wheeler motorcycle — blue technical line-art illustration',
  },
  {
    src: '/assets/vehicles/vehicle-passenger-suv.png',
    alt: 'Passenger SUV — blue technical line-art illustration',
  },
  {
    src: '/assets/vehicles/vehicle-lcv.png',
    alt: 'Light commercial delivery van — blue technical line-art illustration',
  },
  {
    src: '/assets/vehicles/vehicle-hcv.png',
    alt: 'Heavy commercial cargo truck — blue technical line-art illustration',
  },
  {
    src: '/assets/vehicles/vehicle-electric.png',
    alt: 'Electric crossover vehicle — blue technical line-art illustration',
  },
  {
    src: '/assets/vehicles/vehicle-offroad.png',
    alt: 'Off-road 4x4 utility SUV — blue technical line-art illustration',
  },
];

// All four original features from the TyreMate/Manatec Mobility website
export const FEATURES = [
  {
    title: 'Increased Operational Efficiency',
    description:
      '24/7 live vehicle tracking helps avoid potential breakdowns and coordination chaos, increasing operational efficiency.',
    image: '/assets/features/operational-efficiency.jpg',
    fallback: '/assets/services/live-tracking.jpg',
    alt: 'Fleet trucks on highway at dusk — Manatec Mobility operational efficiency through 24/7 live tracking',
  },
  {
    title: 'Maximized Cost Efficiency',
    description:
      'Live monitoring of vital vehicle parameters helps cut down unnecessary costs and increase profitability.',
    image: '/assets/features/cost-efficiency.jpg',
    fallback: '/assets/services/tpms.jpg',
    alt: 'Commercial vehicle maintenance and cost management — Manatec Mobility cost efficiency',
  },
  {
    title: 'Quick Deployment',
    description:
      'Easy installation and configuration helps owners to instantly track their fleet without any delay.',
    image: '/assets/features/quick-deployment.jpg',
    fallback: '/assets/benefits.jpg',
    alt: 'Fleet technician installing telematics device — Manatec TyreMate quick deployment',
  },
  {
    title: 'Improved Quality of Customer Service',
    description:
      'Real-time telematics helps provide live and clear updates to dispatchers anytime and anywhere.',
    image: '/assets/features/customer-service.jpg',
    fallback: '/assets/benefits.jpg',
    alt: 'Fleet dispatcher reviewing live updates — Manatec Mobility improved customer service',
  },
];
