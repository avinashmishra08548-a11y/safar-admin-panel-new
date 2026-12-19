export interface Timestamp {
  seconds?: number;
  nanoseconds?: number;
  toMillis?: () => number;
}

export type VehicleCategory = 'Hatchback' | 'Sedan' | 'SUV' | 'Innova Crysta';
export type TariffCategoryId = 'hatchback' | 'sedan' | 'suv' | 'innova_crysta';
export type BookingStatus =
  | 'Pending'
  | 'Driver Allotted'
  | 'Confirmed'
  | 'Active'
  | 'Completed'
  | 'Cancelled';
export type TripType =
  | 'Round Trip Outstation'
  | 'One Way Outstation'
  | 'Local 8Hr/80Km'
  | 'Airport Transfer';
export type PaymentMode = '20% Advance' | 'Full Paid';
export type DriverDutyStatus = 'Available' | 'On Trip' | 'Off Duty';
export type DriverKycStatus = 'Verified' | 'Pending Review' | 'Expiring Soon';

export type BookingSource =
  | 'Customer Android App'
  | 'Website'
  | 'Admin Created Booking'
  | 'Customer Support Created Booking'
  | 'Corporate Booking';

export type DetailedWorkflowStage =
  | 'Requested'
  | 'Under Review'
  | 'Fare Confirmed'
  | 'Confirmed'
  | 'Driver Assigned'
  | 'Driver Accepted'
  | 'Driver Reached Pickup'
  | 'Trip Started'
  | 'Trip Completed'
  | 'Customer Cancelled'
  | 'Admin Cancelled'
  | 'Driver Unavailable'
  | 'Payment Pending'
  | 'Refund Processing'
  | 'Refunded';

export interface BookingAuditEntry {
  timestamp: string;
  actor: string;
  stage: string;
  note: string;
}

export interface Booking {
  bookingId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerGstin: string;
  tripType: TripType;
  pickupCity: string;
  dropCity: string;
  pickupDate: string; // YYYY-MM-DD
  pickupTime: string;
  returnDate?: string;
  returnTime?: string;
  sameDayReturn?: boolean;
  vehicleCategory: VehicleCategory;
  distanceKm: number;
  bookedDistanceKm?: number;
  extraKm?: number;
  extraKmRate?: number;
  extraKmCharge?: number;
  tripDays: number;
  perKmRate: number;
  baseFare: number;
  driverAllowance: number;
  tollTax?: number;
  stateTax: number;
  parkingCharges?: number;
  nightCharges: number;
  marketDiscount: number;
  gstAmount: number;
  totalFare: number;
  paymentMode: PaymentMode;
  paymentSettlementMode?: string;
  advancePaid: number;
  balanceAmount: number;
  status: BookingStatus;
  workflowStage?: DetailedWorkflowStage;
  bookingSource?: BookingSource;
  specialInstructions?: string;
  internalNotes?: string;
  refundStatus?: 'None' | 'Refund Processing' | 'Refunded';
  refundAmount?: number;
  auditHistory?: BookingAuditEntry[];
  driverName: string;
  driverPhone: string;
  vehicleNumber: string;
  vehicleModel: string;
  invoiceNumber: string;
  invoiceReady: boolean;
  startOdometerKm?: number;
  endOdometerKm?: number;
  pickupOtpVerified?: boolean;
  pickupOtpVerifiedAt?: string;
  completedAt?: string;
  createdBy: string;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
  firestoreDocId?: string;
  syncedCollection?: string;
  timestampMs?: number;
  bookingCode?: string;
  voucherCode?: string;
  ridePin?: string;
  pickupDatetime?: string;
  vehicleTypeRaw?: string;
  rawStatus?: string;
  rawSupabaseRow?: Record<string, unknown>;
}

export interface TariffPlan {
  categoryId: TariffCategoryId;
  vehicleCategory: VehicleCategory;
  sampleModels: string;
  seatingCapacity: number;
  baseRatePerKm: number;
  oneWayRatePerKm: number;
  minKmPerDay: number;
  driverAllowancePerDay: number;
  nightChargeDefault: number;
  stateTaxDefault: number;
  gstPercentage: number;
  marketDiscountEnabled: boolean;
  marketDiscountAmount: number;
  createdBy: string;
  updatedAt?: Timestamp | null;
}

export interface FleetDriver {
  driverId: string;
  driverName: string;
  driverPhone: string;
  alternatePhone?: string;
  email?: string;
  currentAddress?: string;
  permanentAddress?: string;
  vehicleNumber: string;
  vehicleModel: string;
  vehicleCategory: VehicleCategory;
  homeBaseCity: string;
  dutyStatus: DriverDutyStatus;
  kycStatus: DriverKycStatus;
  dlNumber: string;
  dlExpiryDate?: string;
  aadhaarKycRef?: string;
  policeVerificationStatus?: 'Verified' | 'Pending' | 'In Progress';
  emergencyContact?: string;
  joiningDate?: string;
  employmentType?: 'Full-Time Fleet' | 'Commission Partner' | 'Vendor Attached';
  commissionPct?: number;
  bankUpiDetails?: string;
  internalRemarks?: string;
  rcVerified: boolean;
  insuranceVerified: boolean;
  rating: number;
  completedTrips: number;
  totalEarnings: number;
  commissionDeducted: number;
  pendingPayout: number;
  createdBy: string;
  updatedAt?: Timestamp | null;
}

export interface FleetVehicle {
  vehicleId: string;
  registrationNumber: string;
  makeAndModel: string;
  category:
    | 'Hatchback'
    | 'Sedan'
    | 'SUV'
    | 'Ertiga / 6 Seater'
    | 'Innova'
    | 'Innova Crysta'
    | 'Tempo Traveller'
    | 'Luxury Vehicles';
  seatingCapacity: number;
  acType: 'AC' | 'Non-AC';
  fuelType: 'CNG' | 'Diesel' | 'Petrol' | 'Electric';
  permitType: 'All-India Tourist Permit (AITP)' | 'State Commercial Permit';
  insuranceExpiry: string;
  fitnessExpiry: string;
  pucExpiry: string;
  assignedDriverName: string;
  assignedDriverPhone: string;
  ownerVendorName: string;
  availabilityStatus: 'Available' | 'On Trip' | 'Maintenance' | 'Inactive';
  lastMaintenanceDate: string;
}

export type SupportTicketCategory =
  | 'Booking Related'
  | 'Driver Related'
  | 'Payment Related'
  | 'Refund Related'
  | 'Lost and Found'
  | 'Trip Experience'
  | 'Cancellation'
  | 'Other Issues';

export interface SupportTicket {
  ticketId: string;
  bookingId: string;
  customerName: string;
  customerPhone: string;
  category: SupportTicketCategory;
  priority: 'High' | 'Medium' | 'Low';
  status: 'Open' | 'In Progress' | 'Escalated' | 'Resolved';
  assignedAgent: string;
  subject: string;
  internalNotes: string;
  refundRequestedAmount: number;
  createdAt: string;
  resolutionSummary?: string;
}

export interface CmsPortalConfig {
  heroHeadline: string;
  promoBannerText: string;
  promoCode: string;
  promoDiscountInr: number;
  minimumAndroidAppVersion: string;
  maintenanceMode: boolean;
  bookingAvailabilityOnline: boolean;
  serviceableCities: string;
  popularRoutesList: string;
  cancellationPolicySummary: string;
  termsAndConditionsSummary: string;
  whatsappBookingConfirmTemplate: string;
  whatsappDriverAssignedTemplate: string;
  smsOtpAndAlertTemplate: string;
}

export const BLUEPRINT_CONSTRAINTS = {
  BOOKING_ID_REGEX: /^SIC[0-9]{4,10}$/,
  DRIVER_ID_REGEX: /^DRV[0-9]{3,8}$/,
  PHONE_REGEX: /^[0-9+ -]{10,16}$/,
  DATE_REGEX: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  MAX_CUSTOMER_NAME: 80,
  MAX_PHONE: 16,
  MAX_EMAIL: 100,
  MAX_GSTIN: 20,
  MAX_CITY: 120,
  MAX_DRIVER_NAME: 80,
  MAX_VEHICLE_NUMBER: 20,
  MAX_VEHICLE_MODEL: 60,
  MAX_INVOICE_NUMBER: 32,
  MAX_SAMPLE_MODELS: 100,
  MAX_DL_NUMBER: 25,
} as const;

export function sanitizeString(val: string, maxLength: number): string {
  return val.trim().slice(0, maxLength);
}

export function clampNumber(val: number, min: number, max: number): number {
  if (Number.isNaN(val)) return min;
  return Math.min(Math.max(Math.round(val), min), max);
}

/* ============================================================================
 * OFFICIAL COMPANY GST, CONTACT, SIGNATURE & BRANDING CONSTANTS
 * ========================================================================== */
export const OFFICIAL_GSTIN = '07DQHPA3025F1ZD';
export const OFFICIAL_SAC_CODE = '996412';
export const OFFICIAL_LOGO_URL =
  '/assets/aistudio/file_0000000069908211adc71b630e4b7dee_2c93ef6f.png';
export const OFFICIAL_BANNER_URL =
  '/assets/aistudio/Screenshot_20261024_012510_Chrome_60fd6972.jpg';
export const OFFICIAL_SIGNATURE_URL =
  '/assets/aistudio/IMG-20260726-WA0012_a92b8f1b.jpg';
export const OFFICIAL_COMPANY_NAME = 'SAFARINDIACABS';
export const OFFICIAL_LEGAL_NAME = 'SAFARINDIACABS';
export const OFFICIAL_SUBTITLE =
  'A1 COMMERCIAL CAB & CORPORATE TRAVEL SERVICES • NORTH INDIA';
export const OFFICIAL_PROPRIETOR = 'Aman Mishra';
export const OFFICIAL_EMAIL = 'Safarindiacabs01@gmail.com';
export const OFFICIAL_HELPLINE = '+91 9570571516';
export const OFFICIAL_ADMIN_WHATSAPP = '919570571516';
export const OFFICIAL_REGISTERED_ADDRESS =
  'H NO 143 STREET 4 JHARODA MAJRA NORTH DELHI BURARI 110084';
export const OFFICIAL_ADMIN_PORTAL_URL = 'https://admin.safarindiacabs.com';
export const OFFICIAL_TAGLINE = 'Your Journey, Our Priority';
export const ANDROID_PACKAGE_NAME = 'com.safarindiacabs.app';

/* ============================================================================
 * GOOGLE MAPS PLATFORM, CASHFREE & META WHATSAPP SERVER-MANAGED CONFIG REFERENCES
 * Secrets are strictly loaded on the server / Supabase Edge Functions — never in browser bundles.
 * ========================================================================== */
export const GOOGLE_MAPS_CONFIG = {
  autocompleteEndpoint: '/api/admin/google-maps/autocomplete',
  routeEndpoint: '/api/admin/google-maps/route',
} as const;

export const WHATSAPP_CLOUD_CONFIG = {
  phoneNumberId: '',
  wabaId: '',
  accessToken: '',
  endpoint: '',
  adminWhatsappNumber: '919570571516',
} as const;

export const CASHFREE_DEFAULT_CONFIG = {
  verifyOrderEndpoint: '/api/admin/cashfree/verify-order',
  webhookEndpoint: '/api/webhooks/cashfree',
} as const;

export const RAZORPAY_DEFAULT_CONFIG = {
  keyId: '',
  createOrderEndpoint: '/api/admin/cashfree/status',
  verifyPaymentEndpoint: '/api/admin/cashfree/verify-order',
} as const;

export interface CustomBillDraft {
  invoiceNumber: string;
  bookingId: string;
  invoiceDate: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerGstin: string;
  billingCompanyName: string;
  tripType: TripType;
  sameDayReturn?: boolean;
  pickupCity: string;
  dropCity: string;
  pickupDate: string;
  pickupTime: string;
  vehicleCategory: VehicleCategory;
  vehicleModel: string;
  vehicleNumber: string;
  driverName: string;
  driverPhone: string;
  distanceKm: number;
  bookedDistanceKm?: number;
  extraKm?: number;
  extraKmRate?: number;
  extraKmCharge?: number;
  startOdometerKm?: number;
  endOdometerKm?: number;
  tripDays: number;
  perKmRate: number;
  baseFare: number;
  driverAllowance: number;
  tollTax: number;
  stateTax: number;
  nightCharges: number;
  parkingTollExtra: number;
  marketDiscount: number;
  includeGst: boolean;
  gstPercentage: number;
  advancePaid: number;
  paymentMode: PaymentMode;
  paymentSettlementMode?: string;
  includeMohurStamp: boolean;
  includeDigitalSign: boolean;
  authorizedSignatoryName: string;
  digitalSignatureTimestamp?: string;
  notes: string;
}

export interface GatewayConfig {
  razorpayEnabled: boolean;
  razorpayMode: 'Live' | 'Test';
  razorpayKeyId: string;
  razorpayWebhookSecret: string;
  autoSplitAdvance20Pct: boolean;
  upiIntentEnabled: boolean;
  merchantUpiId: string;
  googleMapsEnabled: boolean;
  googleMapsRegion: string;
  smsGatewayProvider: 'MSG91' | 'Fast2SMS';
  smsEnabled: boolean;
  smsSenderId: string;
  smsDltEntityId: string;
  smsBookingTemplateId: string;
  whatsappApiEnabled: boolean;
  whatsappBusinessPhone: string;
  whatsappPhoneNumberId: string;
  whatsappWabaId: string;
  whatsappAccessToken: string;
  autoWhatsappOnDriverAssign: boolean;
}

export interface AppReleaseInfo {
  packageName: string;
  appName: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  aabSizeMb: string;
  apkSizeMb: string;
  lastBuildDate: string;
  keystoreAlias: string;
  sha1Fingerprint: string;
  sha256Fingerprint: string;
  playStoreTrack: string;
  adminPinEnabled: boolean;
  adminSecurityPin: string;
}

export const DEFAULT_GATEWAY_CONFIG: GatewayConfig = {
  razorpayEnabled: false,
  razorpayMode: 'Live',
  razorpayKeyId: '',
  razorpayWebhookSecret: '',
  autoSplitAdvance20Pct: true,
  upiIntentEnabled: true,
  merchantUpiId: 'safarindiacabs@icici',
  googleMapsEnabled: true,
  googleMapsRegion: 'IN',
  smsGatewayProvider: 'MSG91',
  smsEnabled: true,
  smsSenderId: 'SAFRCB',
  smsDltEntityId: '',
  smsBookingTemplateId: '',
  whatsappApiEnabled: true,
  whatsappBusinessPhone: OFFICIAL_HELPLINE,
  whatsappPhoneNumberId: '',
  whatsappWabaId: '',
  whatsappAccessToken: '',
  autoWhatsappOnDriverAssign: true,
};

export const DEFAULT_APP_RELEASE_INFO: AppReleaseInfo = {
  packageName: 'com.safarindiacabs.app',
  appName: 'Safar India Cabs - Outstation & Local Taxi',
  versionName: '2.6.0-prod',
  versionCode: 46,
  minSdk: 24,
  targetSdk: 35,
  aabSizeMb: '18.4 MB',
  apkSizeMb: '24.8 MB',
  lastBuildDate: '2026-11-02 11:50 IST',
  keystoreAlias: 'safarindiacabs-release-key',
  sha1Fingerprint: 'Configured on Play Console',
  sha256Fingerprint: 'Configured on Play Console',
  playStoreTrack: 'Production (Full Rollout)',
  adminPinEnabled: false,
  adminSecurityPin: '',
};

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatINRDecimal(amount: number): string {
  return `INR ${Math.round(amount).toLocaleString('en-IN')}.00`;
}

/**
 * Exact 4-digit deterministic Ride Boarding PIN used by safarindiacabs.com
 * (e.g., 'SIC2627' -> '3551' -> 'PIN 3551')
 */
export function computeRideBoardingPin(bookingId: string): string {
  const clean = String(bookingId || 'SIC1001').toUpperCase().trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const pin = 1000 + (Math.abs(hash) % 9000);
  return String(pin);
}

/**
 * Exact Voucher / Invoice Code used by safarindiacabs.com
 * (e.g., 'SIC2627' -> 'VCR-SIC2627', or 'INV-SIC2627' when Completed)
 */
export function computeBookingVoucherCode(
  bookingId: string,
  status?: string
): string {
  const clean = String(bookingId || 'SIC1001').toUpperCase().trim();
  const suffix = clean.replace(/^SIC-?/i, '') || '1001';
  const isCompleted = String(status || '').toLowerCase().includes('complete');
  return isCompleted ? `INV-SIC${suffix}` : `VCR-SIC${suffix}`;
}

/**
 * Full descriptive vehicle title matching safarindiacabs.com My Rides view
 */
export function formatDescriptiveVehicleName(
  rawVehicleType: string,
  category: VehicleCategory
): string {
  const trimmed = String(rawVehicleType || '').trim();
  if (trimmed.includes('(') && trimmed.includes(')')) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes('hatch') || lower.includes('compact') || category === 'Hatchback') {
    return 'Compact / Hatchback AC (WagonR, Tata Indica, Celerio, Tiago)';
  }
  if (lower.includes('innova') || lower.includes('crysta') || category === 'Innova Crysta') {
    return 'Toyota Innova Crysta 7+1 AC';
  }
  if (lower.includes('suv') || lower.includes('ertiga') || category === 'SUV') {
    return 'SUV / MUV 6+1 AC (Maruti Ertiga, Kia Carens, Scorpio)';
  }
  return 'Comfort Sedan AC (Swift Dzire, Hyundai Aura, Honda Amaze)';
}

/**
 * Fixed Route Matrix & City-Pair Distance Resolver matching safarindiacabs.com
 * Ensures routes like Patna -> Hajipur resolve to 27 KM, Base Cab Fare ₹446, Driver Allowance ₹220
 */
interface FixedRoutePricingSpec {
  km: number;
  isBiharJharkhandFixed: boolean;
  rates?: {
    Hatchback: number;
    Sedan: number;
    SUV: number;
    'Innova Crysta': number;
  };
}

const SAFAR_FIXED_ROUTE_SPECS: Record<string, FixedRoutePricingSpec> = {
  'patna-hajipur': {
    km: 27,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 699, Sedan: 780, SUV: 1050, 'Innova Crysta': 1299 },
  },
  'patna-danapur': {
    km: 15,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 499, Sedan: 550, SUV: 750, 'Innova Crysta': 950 },
  },
  'patna-bihta': {
    km: 34,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 780, Sedan: 850, SUV: 1150, 'Innova Crysta': 1399 },
  },
  'patna-arrah': {
    km: 55,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1099, Sedan: 1199, SUV: 1599, 'Innova Crysta': 1950 },
  },
  'patna-ara': {
    km: 55,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1099, Sedan: 1199, SUV: 1599, 'Innova Crysta': 1950 },
  },
  'patna-chhapra': {
    km: 70,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1299, Sedan: 1450, SUV: 1950, 'Innova Crysta': 2400 },
  },
  'patna-chapra': {
    km: 70,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1299, Sedan: 1450, SUV: 1950, 'Innova Crysta': 2400 },
  },
  'patna-muzaffarpur': {
    km: 74,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1350, Sedan: 1499, SUV: 1999, 'Innova Crysta': 2499 },
  },
  'patna-biharsharif': {
    km: 74,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1350, Sedan: 1499, SUV: 1999, 'Innova Crysta': 2450 },
  },
  'patna-nalanda': {
    km: 88,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1499, Sedan: 1680, SUV: 2250, 'Innova Crysta': 2750 },
  },
  'patna-rajgir': {
    km: 102,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1650, Sedan: 1850, SUV: 2450, 'Innova Crysta': 2999 },
  },
  'patna-gaya': {
    km: 105,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1699, Sedan: 1899, SUV: 2550, 'Innova Crysta': 3100 },
  },
  'patna-bodhgaya': {
    km: 118,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1850, Sedan: 2050, SUV: 2750, 'Innova Crysta': 3350 },
  },
  'patna-begusarai': {
    km: 125,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1950, Sedan: 2150, SUV: 2899, 'Innova Crysta': 3500 },
  },
  'patna-darbhanga': {
    km: 138,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 2099, Sedan: 2299, SUV: 3100, 'Innova Crysta': 3750 },
  },
  'patna-samastipur': {
    km: 95,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1599, Sedan: 1799, SUV: 2399, 'Innova Crysta': 2899 },
  },
  'patna-siwan': {
    km: 135,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 2050, Sedan: 2250, SUV: 2999, 'Innova Crysta': 3650 },
  },
  'patna-motihari': {
    km: 152,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 2250, Sedan: 2499, SUV: 3350, 'Innova Crysta': 4100 },
  },
  'patna-bettiah': {
    km: 192,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 2699, Sedan: 2999, SUV: 3950, 'Innova Crysta': 4750 },
  },
  'patna-sasaram': {
    km: 155,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 2250, Sedan: 2499, SUV: 3350, 'Innova Crysta': 4100 },
  },
  'patna-buxar': {
    km: 128,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1950, Sedan: 2150, SUV: 2899, 'Innova Crysta': 3500 },
  },
  'patna-bhagalpur': {
    km: 225,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 3150, Sedan: 3450, SUV: 4600, 'Innova Crysta': 5600 },
  },
  'patna-purnia': {
    km: 310,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 4100, Sedan: 4499, SUV: 5900, 'Innova Crysta': 7200 },
  },
  'patna-deoghar': {
    km: 255,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 3450, Sedan: 3799, SUV: 4999, 'Innova Crysta': 6100 },
  },
  'patna-ranchi': {
    km: 325,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 4299, Sedan: 4699, SUV: 6250, 'Innova Crysta': 7550 },
  },
  'ranchi-jamshedpur': {
    km: 130,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1899, Sedan: 2099, SUV: 2799, 'Innova Crysta': 3450 },
  },
  'ranchi-dhanbad': {
    km: 150,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 2099, Sedan: 2350, SUV: 3150, 'Innova Crysta': 3850 },
  },
  'ranchi-bokaro': {
    km: 112,
    isBiharJharkhandFixed: true,
    rates: { Hatchback: 1699, Sedan: 1899, SUV: 2499, 'Innova Crysta': 3100 },
  },
  'delhi-agra': { km: 230, isBiharJharkhandFixed: false },
  'delhi-jaipur': { km: 275, isBiharJharkhandFixed: false },
  'delhi-chandigarh': { km: 250, isBiharJharkhandFixed: false },
  'delhi-haridwar': { km: 220, isBiharJharkhandFixed: false },
  'delhi-rishikesh': { km: 245, isBiharJharkhandFixed: false },
  'delhi-dehradun': { km: 255, isBiharJharkhandFixed: false },
  'delhi-shimla': { km: 345, isBiharJharkhandFixed: false },
  'delhi-manali': { km: 535, isBiharJharkhandFixed: false },
  'delhi-amritsar': { km: 450, isBiharJharkhandFixed: false },
  'delhi-lucknow': { km: 530, isBiharJharkhandFixed: false },
};

function extractPrimaryCityToken(location: string): string {
  const firstPart = String(location || '')
    .toLowerCase()
    .split(',')[0]
    .replace(/\b(new|city|junction|airport|station|bihar|jharkhand|up|delhi|ncr)\b/g, ' ')
    .trim();
  const clean = firstPart.replace(/[^a-z]/g, '');
  if (!clean && String(location || '').toLowerCase().includes('delhi')) {
    return 'delhi';
  }
  return clean;
}

export function resolveRouteDistanceAndFixedFare(
  pickupCity: string,
  dropCity: string,
  vehicleCategory: VehicleCategory,
  tripType: TripType,
  tripDays: number
): {
  distanceKm: number;
  baseFare?: number;
  driverAllowance?: number;
  isFixedRoute: boolean;
} {
  const c1 = extractPrimaryCityToken(pickupCity);
  const c2 = extractPrimaryCityToken(dropCity);
  const keyForward = `${c1}-${c2}`;
  const keyReverse = `${c2}-${c1}`;
  const spec =
    SAFAR_FIXED_ROUTE_SPECS[keyForward] || SAFAR_FIXED_ROUTE_SPECS[keyReverse];

  const isOneWay = tripType === 'One Way Outstation';
  const days = Math.max(1, tripDays);

  if (spec) {
    const distanceKm = isOneWay ? spec.km : spec.km * 2;
    if (spec.isBiharJharkhandFixed && spec.rates) {
      const oneWayFixedTotal =
        spec.rates[vehicleCategory] || spec.rates.Sedan || 780;
      const routeFixedTotal = isOneWay
        ? oneWayFixedTotal
        : Math.round(oneWayFixedTotal * 1.82);
      const driverAllowance = (isOneWay ? 220 : 250) * days;
      const preGst = Math.round(routeFixedTotal / 1.05);
      const baseFare = Math.max(250, preGst - driverAllowance);
      return {
        distanceKm,
        baseFare,
        driverAllowance,
        isFixedRoute: true,
      };
    }
    return {
      distanceKm,
      driverAllowance: 260 * days,
      isFixedRoute: false,
    };
  }

  return {
    distanceKm: 250,
    driverAllowance: 260 * days,
    isFixedRoute: false,
  };
}

/**
 * Converts a numeric INR amount into formal Indian English words
 * e.g. 7860 -> "Rupees Seven Thousand Eight Hundred and Sixty Only"
 */
export function numberToIndianWords(amount: number): string {
  const num = Math.max(0, Math.round(amount));
  if (num === 0) return 'Rupees Zero Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const convertBelowThousand = (n: number): string => {
    let str = '';
    if (n >= 100) {
      str += `${ones[Math.floor(n / 100)]} Hundred`;
      n %= 100;
      if (n > 0) str += ' and ';
    }
    if (n >= 20) {
      str += tens[Math.floor(n / 10)];
      if (n % 10 > 0) str += ` ${ones[n % 10]}`;
    } else if (n > 0) {
      str += ones[n];
    }
    return str;
  };

  let remaining = num;
  const parts: string[] = [];

  if (remaining >= 10000000) {
    const crores = Math.floor(remaining / 10000000);
    parts.push(`${convertBelowThousand(crores)} Crore`);
    remaining %= 10000000;
  }
  if (remaining >= 100000) {
    const lakhs = Math.floor(remaining / 100000);
    parts.push(`${convertBelowThousand(lakhs)} Lakh`);
    remaining %= 100000;
  }
  if (remaining >= 1000) {
    const thousands = Math.floor(remaining / 1000);
    parts.push(`${convertBelowThousand(thousands)} Thousand`);
    remaining %= 1000;
  }
  if (remaining > 0) {
    parts.push(convertBelowThousand(remaining));
  }

  return `Rupees ${parts.join(' ')} Only`;
}

/**
 * Identifies legacy sample/demo bookings so they are stripped from local storage.
 */
const LEGACY_SAMPLE_CUSTOMERS = new Set([
  'rajeshwari sharma',
  'vikramaditya deshmukh',
  'ananya krishnamurthy',
  'siddharth malhotra',
  'prashant verma',
  'meenakshi sundaram',
  'amitabh verma',
  'gaurav malhotra',
  'priya nair',
]);

const LEGACY_SAMPLE_BOOKING_IDS = new Set([
  'SIC2601',
  'SIC2602',
  'SIC2604',
  'SIC2605',
  'SIC2606',
  'SIC2607',
  'SIC2608',
  'SIC2609',
  'SIC2610',
  'SIC5442',
]);

export function isSampleDemoBooking(b: Booking): boolean {
  if (!b) return false;
  const nameLower = (b.customerName || '').trim().toLowerCase();
  const idUpper = (b.bookingId || '').trim().toUpperCase();
  return (
    LEGACY_SAMPLE_CUSTOMERS.has(nameLower) ||
    LEGACY_SAMPLE_BOOKING_IDS.has(idUpper) ||
    b.createdBy === 'supabase_seed'
  );
}

export const DEFAULT_TARIFF_PLANS: Omit<TariffPlan, 'createdBy' | 'updatedAt'>[] = [
  {
    categoryId: 'hatchback',
    vehicleCategory: 'Hatchback',
    sampleModels: 'Maruti WagonR, Tata Tiago, Celerio CNG',
    seatingCapacity: 4,
    baseRatePerKm: 11,
    oneWayRatePerKm: 13,
    minKmPerDay: 250,
    driverAllowancePerDay: 300,
    nightChargeDefault: 250,
    stateTaxDefault: 450,
    gstPercentage: 5,
    marketDiscountEnabled: true,
    marketDiscountAmount: 200,
  },
  {
    categoryId: 'sedan',
    vehicleCategory: 'Sedan',
    sampleModels: 'Swift Dzire / Toyota Etios',
    seatingCapacity: 4,
    baseRatePerKm: 13,
    oneWayRatePerKm: 15,
    minKmPerDay: 250,
    driverAllowancePerDay: 350,
    nightChargeDefault: 300,
    stateTaxDefault: 550,
    gstPercentage: 5,
    marketDiscountEnabled: true,
    marketDiscountAmount: 200,
  },
  {
    categoryId: 'suv',
    vehicleCategory: 'SUV',
    sampleModels: 'Maruti Ertiga, Kia Carens, Mahindra Marazzo',
    seatingCapacity: 6,
    baseRatePerKm: 17,
    oneWayRatePerKm: 19,
    minKmPerDay: 300,
    driverAllowancePerDay: 400,
    nightChargeDefault: 350,
    stateTaxDefault: 750,
    gstPercentage: 5,
    marketDiscountEnabled: true,
    marketDiscountAmount: 200,
  },
  {
    categoryId: 'innova_crysta',
    vehicleCategory: 'Innova Crysta',
    sampleModels: 'Toyota Innova Crysta 6+1 & 7+1 Captain Seats',
    seatingCapacity: 7,
    baseRatePerKm: 21,
    oneWayRatePerKm: 24,
    minKmPerDay: 300,
    driverAllowancePerDay: 500,
    nightChargeDefault: 400,
    stateTaxDefault: 950,
    gstPercentage: 5,
    marketDiscountEnabled: true,
    marketDiscountAmount: 200,
  },
];

const LEGACY_SAMPLE_DRIVER_NAMES = new Set([
  'rajendra prasad verma',
  'mahendra singh rathore',
  'balwinder singh gill',
]);

export function isSampleDemoDriver(d: FleetDriver): boolean {
  if (!d) return false;
  const nameLower = (d.driverName || '').trim().toLowerCase();
  return LEGACY_SAMPLE_DRIVER_NAMES.has(nameLower);
}

export const INITIAL_SAMPLE_DRIVERS: Omit<FleetDriver, 'createdBy' | 'updatedAt'>[] = [
  {
    driverId: 'DRV201',
    driverName: 'Nitish Kumar',
    driverPhone: '+91 9818944089',
    vehicleNumber: 'HR55BE6324',
    vehicleModel: 'Sedan AC (Swift Dzire / Toyota Etios)',
    vehicleCategory: 'Sedan',
    homeBaseCity: 'North Delhi / Burari',
    dutyStatus: 'Available',
    kycStatus: 'Verified',
    dlNumber: 'DL-0720190048291',
    rcVerified: true,
    insuranceVerified: true,
    rating: 4.9,
    completedTrips: 142,
    totalEarnings: 684000,
    commissionDeducted: 68400,
    pendingPayout: 0,
  },
  {
    driverId: 'DRV202',
    driverName: 'Surinder Singh',
    driverPhone: '+91 9810443210',
    vehicleNumber: 'DL01CAB8821',
    vehicleModel: 'Toyota Innova Crysta 6+1 Captain',
    vehicleCategory: 'Innova Crysta',
    homeBaseCity: 'IGI Airport / Mahipalpur',
    dutyStatus: 'On Trip',
    kycStatus: 'Verified',
    dlNumber: 'DL-0420170091823',
    rcVerified: true,
    insuranceVerified: true,
    rating: 4.8,
    completedTrips: 98,
    totalEarnings: 592000,
    commissionDeducted: 59200,
    pendingPayout: 4200,
  },
  {
    driverId: 'DRV203',
    driverName: 'Rajeev Tiwari',
    driverPhone: '+91 9910567123',
    vehicleNumber: 'UP16KT7742',
    vehicleModel: 'Maruti Ertiga Smart Hybrid AC',
    vehicleCategory: 'SUV',
    homeBaseCity: 'Noida Sector 62 / Ghaziabad',
    dutyStatus: 'Available',
    kycStatus: 'Verified',
    dlNumber: 'UP-1620200034912',
    rcVerified: true,
    insuranceVerified: true,
    rating: 4.9,
    completedTrips: 84,
    totalEarnings: 412000,
    commissionDeducted: 41200,
    pendingPayout: 0,
  },
];

export const INITIAL_SAMPLE_BOOKINGS: Omit<
  Booking,
  'createdBy' | 'createdAt' | 'updatedAt'
>[] = [];

export function extractTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val > 1e12 ? val : val * 1000;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object' && val !== null) {
    if (
      'toMillis' in val &&
      typeof (val as { toMillis: () => number }).toMillis === 'function'
    ) {
      return (val as { toMillis: () => number }).toMillis();
    }
    if (
      'seconds' in val &&
      typeof (val as { seconds: number }).seconds === 'number'
    ) {
      return (val as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export function sortBookingsNewestFirst(list: Booking[]): Booking[] {
  return [...list].sort((a, b) => {
    const tA =
      a.timestampMs ||
      extractTimestampMs(a.createdAt) ||
      extractTimestampMs(a.updatedAt) ||
      0;
    const tB =
      b.timestampMs ||
      extractTimestampMs(b.createdAt) ||
      extractTimestampMs(b.updatedAt) ||
      0;
    if (tB !== tA) return tB - tA;
    return (b.bookingId || '').localeCompare(a.bookingId || '');
  });
}

/**
 * Normalizes any incoming booking document from Supabase (`public.bookings`) or
 * Customer Website `safarindiacabs.com` into a complete, type-safe Booking record
 * including Billed Distance, Base Cab Fare, Driver Allowance, Voucher Code, and Ride PIN.
 */
export function normalizeIncomingBooking(
  docId: string,
  raw: Record<string, unknown> | null | undefined,
  collectionName = 'bookings'
): Booking | null {
  if (!raw || typeof raw !== 'object') return null;

  const explicitId = String(
    raw.booking_code ||
      raw.bookingCode ||
      raw.bookingId ||
      raw.booking_id ||
      raw.referenceId ||
      raw.bookingRef ||
      raw.id ||
      ''
  ).trim();
  const explicitDigits = explicitId.replace(/\D/g, '');
  const docDigits = String(docId || '').replace(/\D/g, '');

  const docHash = Math.abs(
    String(docId || '0')
      .split('')
      .reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)
  );

  const rawBookingCode = String(
    raw.booking_code || raw.bookingCode || raw.booking_id || raw.bookingId || ''
  ).trim();

  const bookingId =
    rawBookingCode.length >= 3
      ? rawBookingCode
      : explicitId.toUpperCase().startsWith('SIC') && explicitDigits.length >= 4
        ? `SIC${explicitDigits.slice(0, 8)}`
        : explicitId.length >= 4 &&
            /^[A-Z0-9_-]+$/i.test(explicitId) &&
            !/^\d+$/.test(explicitId)
          ? explicitId.toUpperCase()
          : explicitDigits.length >= 4
            ? `SIC${explicitDigits.slice(-6)}`
            : String(docId || '').toUpperCase().startsWith('SIC') &&
                docDigits.length >= 4
              ? `SIC${docDigits.slice(0, 8)}`
              : `SIC${2608 + (docHash % 7300)}`;

  const customerName = String(
    raw.customerName ||
      raw.customer_name ||
      raw.name ||
      raw.passengerName ||
      raw.userName ||
      'Safar Customer'
  ).trim();

  const rawPhone = String(
    raw.customerPhone ||
      raw.customer_phone ||
      raw.phone ||
      raw.mobile ||
      raw.contactNumber ||
      '+91 9999999999'
  ).trim();

  const customerEmail = String(
    raw.customerEmail || raw.customer_email || raw.email || OFFICIAL_EMAIL
  ).trim();

  const customerGstin = String(raw.customerGstin || raw.gstin || '').trim();

  const rawTrip = String(
    raw.tripType || raw.trip_type || raw.serviceType || raw.journeyType || 'Round Trip Outstation'
  ).toLowerCase();
  const tripType: TripType = rawTrip.includes('one')
    ? 'One Way Outstation'
    : rawTrip.includes('local') || rawTrip.includes('8hr') || rawTrip.includes('rental')
    ? 'Local 8Hr/80Km'
    : rawTrip.includes('airport')
    ? 'Airport Transfer'
    : 'Round Trip Outstation';

  const pickupCity = String(
    raw.pickup ||
      raw.pickup_location ||
      raw.pickupCity ||
      raw.pickup_city ||
      raw.pickupLocation ||
      raw.from ||
      raw.origin ||
      'New Delhi'
  ).trim();

  const dropCity = String(
    raw.drop ||
      raw.drop_location ||
      raw.dropCity ||
      raw.drop_city ||
      raw.dropLocation ||
      raw.to ||
      raw.destination ||
      'Outstation Destination'
  ).trim();

  const todayStr = new Date().toISOString().slice(0, 10);
  const rawPickupDatetime = String(
    raw.pickup_datetime || raw.pickupDatetime || ''
  ).trim();
  const rawDate = String(
    raw.trip_date ||
      raw.pickupDate ||
      raw.pickup_date ||
      raw.travelDate ||
      raw.date ||
      (rawPickupDatetime ? rawPickupDatetime.split(/[T ]/)[0] : '') ||
      todayStr
  ).trim();
  const pickupDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate)
    ? rawDate.slice(0, 10)
    : rawDate.length >= 6
      ? rawDate
      : todayStr;

  const pickupTime = String(
    raw.trip_time ||
      raw.pickupTime ||
      raw.pickup_time ||
      raw.travelTime ||
      raw.time ||
      (rawPickupDatetime.includes('T')
        ? rawPickupDatetime.split('T')[1]?.slice(0, 8) || ''
        : rawPickupDatetime.includes(' ')
          ? rawPickupDatetime.split(' ').slice(1).join(' ').trim()
          : '') ||
      '08:00 AM'
  ).trim();

  const rawCat = String(
    raw.vehicle_type ||
      raw.vehicleCategory ||
      raw.vehicle_category ||
      raw.cabCategory ||
      raw.cabType ||
      raw.carType ||
      raw.vehicle_model ||
      'Sedan'
  ).toLowerCase();
  const vehicleCategory: VehicleCategory =
    rawCat.includes('innova') || rawCat.includes('crysta')
      ? 'Innova Crysta'
      : rawCat.includes('suv') ||
          rawCat.includes('ertiga') ||
          rawCat.includes('carens')
        ? 'SUV'
        : rawCat.includes('hatch') ||
            rawCat.includes('compact') ||
            rawCat.includes('wagon') ||
            rawCat.includes('tiago')
          ? 'Hatchback'
          : 'Sedan';

  const defaultRate =
    vehicleCategory === 'Innova Crysta'
      ? 21
      : vehicleCategory === 'SUV'
        ? 17
        : vehicleCategory === 'Hatchback'
          ? 11
          : 13;

  const tripDays = Math.max(
    1,
    Number(raw.tripDays || raw.trip_days || raw.days || raw.durationDays || 1)
  );
  const sameDayReturn =
    raw.sameDayReturn !== undefined
      ? Boolean(raw.sameDayReturn)
      : tripType === 'Round Trip Outstation' && tripDays === 1;

  // Resolve route distance & safarindiacabs.com fixed-route breakdown when not explicitly stored in Supabase
  const routeResolved = resolveRouteDistanceAndFixedFare(
    pickupCity,
    dropCity,
    vehicleCategory,
    tripType,
    tripDays
  );

  const explicitDistanceKm = Number(
    raw.distanceKm || raw.distance_km || raw.distance || raw.km || 0
  );
  const distanceKm = Math.max(
    1,
    explicitDistanceKm > 0 ? explicitDistanceKm : routeResolved.distanceKm
  );

  const perKmRate = Math.max(
    5,
    Number(
      raw.perKmRate || raw.per_km_rate || raw.ratePerKm || raw.rate || defaultRate
    )
  );

  const tollTax = Math.max(
    0,
    Number(
      raw.toll_charges ?? raw.tollTax ?? raw.toll_tax ?? raw.highwayToll ?? 0
    )
  );
  const stateTax = Math.max(
    0,
    Number(raw.state_tax ?? raw.stateTax ?? raw.permitCharges ?? 0)
  );

  const explicitDriverAllowance = Number(
    raw.driverAllowance ?? raw.driver_allowance ?? raw.driverBata ?? -1
  );
  const driverAllowance =
    explicitDriverAllowance > 0
      ? explicitDriverAllowance
      : routeResolved.driverAllowance ?? 220 * tripDays;

  const nightCharges = Math.max(
    0,
    Number(raw.nightCharges ?? raw.night_charges ?? 0)
  );
  const marketDiscount = Math.max(
    0,
    Number(raw.marketDiscount ?? raw.market_discount ?? raw.discount ?? 0)
  );

  const rawTotal = Number(
    raw.total_fare ||
      raw.totalFare ||
      raw.totalAmount ||
      raw.estimated_fare ||
      raw.fare ||
      raw.amount ||
      0
  );

  const explicitBaseFare = Number(raw.baseFare || raw.base_fare || 0);
  const preTaxFromTotal =
    rawTotal > 0 ? Math.round(rawTotal / 1.05) : Math.round(distanceKm * perKmRate);

  const baseFare =
    explicitBaseFare > 0
      ? explicitBaseFare
      : routeResolved.isFixedRoute && routeResolved.baseFare
        ? routeResolved.baseFare
        : Math.max(
            0,
            preTaxFromTotal -
              driverAllowance -
              tollTax -
              stateTax -
              nightCharges +
              marketDiscount
          );

  const computedTaxable = Math.max(
    0,
    baseFare +
      driverAllowance +
      tollTax +
      stateTax +
      nightCharges -
      marketDiscount
  );
  const gstAmount =
    Number(raw.gstAmount ?? raw.gst_amount ?? -1) >= 0
      ? Number(raw.gstAmount ?? raw.gst_amount)
      : rawTotal > 0 && explicitBaseFare === 0 && !routeResolved.isFixedRoute
        ? Math.max(0, Math.round(rawTotal) - computedTaxable)
        : Math.round(computedTaxable * 0.05);

  const totalFare =
    rawTotal > 0
      ? Math.round(rawTotal)
      : computedTaxable + gstAmount;

  const rawPaymentMode = String(
    raw.paymentMode || raw.payment_mode || raw.payment_status || ''
  ).toLowerCase();
  const advancePaid =
    Number(raw.advance_paid ?? raw.advancePaid ?? raw.paidAmount ?? -1) >= 0
      ? Number(raw.advance_paid ?? raw.advancePaid ?? raw.paidAmount)
      : rawPaymentMode.includes('full') || rawPaymentMode.includes('100')
        ? totalFare
        : Math.round(totalFare * 0.2);

  const balanceAmount =
    Number(
      raw.balance_due ??
        raw.remaining_balance ??
        raw.balanceAmount ??
        raw.balance_amount ??
        raw.dueAmount ??
        -1
    ) >= 0
      ? Number(
          raw.balance_due ??
            raw.remaining_balance ??
            raw.balanceAmount ??
            raw.balance_amount ??
            raw.dueAmount
        )
      : Math.max(0, totalFare - advancePaid);

  const paymentMode: PaymentMode =
    rawPaymentMode.includes('full') ||
    rawPaymentMode.includes('100') ||
    (balanceAmount === 0 && advancePaid > 0)
      ? 'Full Paid'
      : '20% Advance';

  const rawStatusOriginal = String(raw.status ?? '').trim();
  const rawStatus = rawStatusOriginal.toLowerCase();
  const hasDriverAssigned = Boolean(
    (raw.driver_name || raw.driverName) &&
      (raw.vehicle_number || raw.vehicleNumber)
  );
  const status: BookingStatus = rawStatus.includes('complete')
    ? 'Completed'
    : rawStatus.includes('cancel')
      ? 'Cancelled'
      : rawStatus.includes('driver_assigned') ||
          rawStatus.includes('allot') ||
          rawStatus.includes('assign')
        ? 'Driver Allotted'
        : rawStatus.includes('active') ||
            rawStatus.includes('started') ||
            rawStatus.includes('ongoing') ||
            rawStatus.includes('pickup') ||
            rawStatus.includes('ready') ||
            rawStatus.includes('trip')
          ? 'Active'
          : rawStatus.includes('unpaid') ||
              rawStatus.includes('pending') ||
              rawStatus.includes('created') ||
              rawStatus.includes('initiated') ||
              !rawStatus
            ? 'Pending'
            : rawStatus.includes('confirm') || rawStatus.includes('paid')
              ? hasDriverAssigned
                ? 'Driver Allotted'
                : 'Confirmed'
              : 'Pending';

  const createdAtVal =
    (raw.created_at as string) || (raw.createdAt as Timestamp | string) || null;

  const voucherCode = String(
    raw.voucher_code ||
      raw.voucherCode ||
      computeBookingVoucherCode(bookingId, status)
  ).trim();

  const ridePin = String(
    raw.ride_pin || raw.ridePin || computeRideBoardingPin(bookingId)
  ).trim();

  const descriptiveVehicle = formatDescriptiveVehicleName(
    String(raw.vehicle_type || raw.vehicleCategory || vehicleCategory),
    vehicleCategory
  );

  const extraKm = Math.max(
    0,
    Number(raw.extra_km ?? raw.extraKm ?? 0)
  );
  const extraKmRate = Math.max(
    5,
    Number(raw.extra_km_rate ?? raw.extraKmRate ?? perKmRate)
  );
  const extraKmCharge = Math.max(
    0,
    Number(
      raw.extra_km_charge ??
        raw.extraKmCharge ??
        (extraKm > 0 ? Math.round(extraKm * extraKmRate) : 0)
    )
  );
  const bookedDistanceKm = Math.max(
    1,
    Number(
      raw.booked_distance_km ??
        raw.bookedDistanceKm ??
        (extraKm > 0 && distanceKm > extraKm ? distanceKm - extraKm : distanceKm)
    )
  );
  const parkingCharges = Math.max(
    0,
    Number(raw.parking_charges ?? raw.parkingCharges ?? 0)
  );
  const startOdometerKm =
    raw.start_odometer_km !== undefined && raw.start_odometer_km !== null && Number(raw.start_odometer_km) > 0
      ? Number(raw.start_odometer_km)
      : raw.startOdometerKm !== undefined && Number(raw.startOdometerKm) > 0
        ? Number(raw.startOdometerKm)
        : undefined;
  const endOdometerKm =
    raw.end_odometer_km !== undefined && raw.end_odometer_km !== null && Number(raw.end_odometer_km) > 0
      ? Number(raw.end_odometer_km)
      : raw.endOdometerKm !== undefined && Number(raw.endOdometerKm) > 0
        ? Number(raw.endOdometerKm)
        : undefined;
  const pickupOtpVerified = Boolean(
    raw.otp_verified ??
      raw.pickupOtpVerified ??
      (status === 'Active' || status === 'Completed')
  );
  const pickupOtpVerifiedAt =
    typeof raw.otp_verified_at === 'string'
      ? raw.otp_verified_at
      : typeof raw.pickupOtpVerifiedAt === 'string'
        ? raw.pickupOtpVerifiedAt
        : undefined;
  const completedAt =
    typeof raw.completed_at === 'string'
      ? raw.completed_at
      : typeof raw.completedAt === 'string'
        ? raw.completedAt
        : undefined;
  const paymentSettlementMode =
    typeof raw.payment_settlement_mode === 'string'
      ? raw.payment_settlement_mode
      : typeof raw.paymentSettlementMode === 'string'
        ? raw.paymentSettlementMode
        : undefined;

  const normalized: Booking = {
    bookingId,
    customerName,
    customerPhone: rawPhone,
    customerEmail,
    customerGstin,
    tripType,
    pickupCity,
    dropCity,
    pickupDate,
    pickupTime,
    sameDayReturn,
    vehicleCategory,
    distanceKm,
    bookedDistanceKm,
    extraKm,
    extraKmRate,
    extraKmCharge,
    tripDays,
    perKmRate,
    baseFare,
    driverAllowance,
    tollTax,
    stateTax,
    parkingCharges,
    nightCharges,
    marketDiscount,
    gstAmount,
    totalFare,
    paymentMode,
    paymentSettlementMode,
    advancePaid,
    balanceAmount,
    status,
    workflowStage:
      (raw.workflowStage as DetailedWorkflowStage) ||
      (raw.workflow_stage as DetailedWorkflowStage) ||
      (status === 'Completed'
        ? 'Trip Completed'
        : status === 'Active'
          ? 'Trip Started'
          : status === 'Driver Allotted'
            ? 'Driver Assigned'
            : status === 'Confirmed'
              ? 'Confirmed'
              : 'Requested'),
    bookingSource:
      (raw.bookingSource as BookingSource) ||
      (raw.booking_source as BookingSource) ||
      'Website',
    specialInstructions: String(
      raw.specialInstructions || raw.special_instructions || raw.notes || ''
    ),
    internalNotes: String(raw.internalNotes || raw.internal_notes || ''),
    driverName: String(raw.driver_name || raw.driverName || ''),
    driverPhone: String(raw.driver_phone || raw.driverPhone || ''),
    vehicleNumber: String(raw.vehicle_number || raw.vehicleNumber || ''),
    vehicleModel: String(
      raw.vehicle_model ||
        raw.vehicleModel ||
        descriptiveVehicle
    ),
    invoiceNumber: String(
      raw.invoice_number ||
        raw.invoiceNumber ||
        (status === 'Completed'
          ? `INV-SIC${bookingId.replace(/\D/g, '') || '2608'}`
          : voucherCode)
    ),
    invoiceReady: Boolean(
      raw.invoice_ready ?? raw.invoiceReady ?? status === 'Completed'
    ),
    startOdometerKm,
    endOdometerKm,
    pickupOtpVerified,
    pickupOtpVerifiedAt,
    completedAt,
    createdBy: String(raw.createdBy || raw.userId || 'supabase_live'),
    createdAt: createdAtVal,
    updatedAt: (raw.updatedAt as Timestamp | string) || createdAtVal,
    firestoreDocId: String(raw.id || docId || bookingId),
    syncedCollection: collectionName,
    timestampMs:
      extractTimestampMs(raw.created_at) ||
      extractTimestampMs(raw.createdAt) ||
      extractTimestampMs(raw.updatedAt) ||
      extractTimestampMs(raw.timestamp) ||
      extractTimestampMs(raw.bookedAt) ||
      Number(raw.timestampMs || Date.now()),
    bookingCode: rawBookingCode || bookingId,
    voucherCode,
    ridePin,
    pickupDatetime:
      rawPickupDatetime || `${pickupDate} · ${pickupTime}`.trim(),
    vehicleTypeRaw: descriptiveVehicle,
    rawStatus: String(
      rawStatusOriginal ||
        (status === 'Driver Allotted'
          ? 'DRIVER_ASSIGNED'
          : status === 'Active'
            ? 'PICKUP_READY'
            : status === 'Completed'
              ? 'COMPLETED'
              : status === 'Confirmed'
                ? 'CONFIRMED'
                : status === 'Cancelled'
                  ? 'CANCELLED'
                  : 'PENDING')
    ).trim(),
    rawSupabaseRow: { ...raw },
  };

  return normalized;
}

