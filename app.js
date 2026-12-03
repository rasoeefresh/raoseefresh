/**
 * Rasoee Fresh Supermarket - Core Application Logic
 * Integrates Blinkit-style quick commerce with Instant Direct UPI (0% Fee, GPay/PhonePe/Paytm QR),
 * Cash on Delivery, and WhatsApp order dispatch.
 */

// Global State
const state = {
  products: [],
  config: {},
  cart: {}, // { [productId]: quantity }
  activeCategory: 'all',
  searchQuery: '',
  tipAmount: 0,
  selectedPaymentMethod: 'cod', // 'cod' (primary default), 'upi_qr'
  currentUser: null,
  deliveryAddress: {
    name: '',
    phone: '',
    flat: '',
    street: '',
    landmark: '',
    instructions: 'Ring the doorbell and leave at door'
  },
  currentTrackingOrder: null,
  pendingUpiOrder: null
};

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  loadConfigAndData();
  setupEventListeners();
  renderCategories();
  renderProducts();
  updateCartUI();
  setupSearchPlaceholderRotation();
  checkUrlParamsForTracking();
  setupCrossTabSync();
});

// ================= UNIVERSAL CUSTOMER DATA NORMALIZER & AUTO-FILL =================
function normalizeCustomerData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cleanPhone = String(raw.phone || raw.mobile || (raw.customer && raw.customer.phone) || '').replace(/\D/g, '').slice(-10);

  const flat = raw.flat || 
               (raw.address && typeof raw.address === 'object' ? raw.address.flat : '') || 
               (raw.savedAddresses && raw.savedAddresses[0] ? raw.savedAddresses[0].flat : '') || 
               (typeof raw.address === 'string' ? raw.address.split(',')[0].trim() : '') || '';

  const street = raw.street || 
                 (raw.address && typeof raw.address === 'object' ? raw.address.street : '') || 
                 (raw.savedAddresses && raw.savedAddresses[0] ? raw.savedAddresses[0].street : '') || 
                 (typeof raw.address === 'string' ? raw.address.split(',').slice(1).join(',').trim() : '') || '';

  const landmark = raw.landmark || 
                   (raw.address && typeof raw.address === 'object' ? raw.address.landmark : '') || 
                   (raw.savedAddresses && raw.savedAddresses[0] ? raw.savedAddresses[0].landmark : '') || '';

  const name = raw.name || raw.customerName || (raw.customer && raw.customer.name) || '';
  const instructions = raw.instructions || raw.notes || (raw.deliveryAddress && raw.deliveryAddress.instructions) || 'Leave at door & ring bell';
  const defaultCity = (typeof getStoreConfig === 'function' ? (getStoreConfig().city || '') : '');
  const defaultPin = (typeof getStoreConfig === 'function' ? (getStoreConfig().pincode || '') : '');
  const city = raw.city || (raw.address && typeof raw.address === 'object' ? raw.address.city : '') || defaultCity;
  const pincode = raw.pincode || (raw.address && typeof raw.address === 'object' ? raw.address.pincode : '') || defaultPin;

  return {
    id: raw.id || ('usr_' + (cleanPhone ? cleanPhone.slice(-4) : 'guest')),
    name: name,
    phone: cleanPhone,
    flat: flat,
    street: street,
    landmark: landmark,
    instructions: instructions,
    city: city,
    pincode: pincode,
    address: { flat, street, landmark, city, pincode },
    savedAddresses: [{ type: 'Home', flat, street, landmark, city, isDefault: true }]
  };
}

// Universal DOM Address Populator & Sync
function populateAddressFormInputs(forceSource) {
  let data = null;

  if (forceSource) {
    data = normalizeCustomerData(forceSource);
  }

  // 1. Check state.deliveryAddress
  if (!data && state.deliveryAddress && (state.deliveryAddress.phone || state.deliveryAddress.flat)) {
    data = normalizeCustomerData(state.deliveryAddress);
  }

  // 2. Check state.currentUser
  if ((!data || !data.flat) && state.currentUser) {
    const userNorm = normalizeCustomerData(state.currentUser);
    if (userNorm) {
      data = {
        name: userNorm.name || (data ? data.name : ''),
        phone: userNorm.phone || (data ? data.phone : ''),
        flat: userNorm.flat || (data ? data.flat : ''),
        street: userNorm.street || (data ? data.street : ''),
        landmark: userNorm.landmark || (data ? data.landmark : ''),
        instructions: userNorm.instructions || (data ? data.instructions : 'Leave at door & ring bell')
      };
    }
  }

  // 3. Check localStorage 'Rasoee_address'
  if (!data || !data.flat) {
    try {
      const saved = localStorage.getItem('Rasoee_address');
      if (saved) {
        const parsed = normalizeCustomerData(JSON.parse(saved));
        if (parsed && (parsed.flat || parsed.phone)) {
          data = {
            name: parsed.name || (data ? data.name : ''),
            phone: parsed.phone || (data ? data.phone : ''),
            flat: parsed.flat || (data ? data.flat : ''),
            street: parsed.street || (data ? data.street : ''),
            landmark: parsed.landmark || (data ? data.landmark : ''),
            instructions: parsed.instructions || (data ? data.instructions : 'Leave at door & ring bell')
          };
        }
      }
    } catch (e) {}
  }

  // 4. Check localStorage 'Rasoee_current_user'
  if (!data || !data.flat) {
    try {
      const savedUser = localStorage.getItem('Rasoee_current_user');
      if (savedUser) {
        const parsed = normalizeCustomerData(JSON.parse(savedUser));
        if (parsed && (parsed.flat || parsed.phone)) {
          data = {
            name: parsed.name || (data ? data.name : ''),
            phone: parsed.phone || (data ? data.phone : ''),
            flat: parsed.flat || (data ? data.flat : ''),
            street: parsed.street || (data ? data.street : ''),
            landmark: parsed.landmark || (data ? data.landmark : ''),
            instructions: parsed.instructions || (data ? data.instructions : 'Leave at door & ring bell')
          };
        }
      }
    } catch (e) {}
  }

  // 5. Check local Rasoee_users
  if ((!data || !data.flat)) {
    try {
      const users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
      const match = users.find(u => (data && data.phone && u.phone === data.phone) || (state.currentUser && u.phone === state.currentUser.phone));
      if (match) {
        const parsed = normalizeCustomerData(match);
        if (parsed && (parsed.flat || parsed.name)) {
          data = {
            name: parsed.name || (data ? data.name : ''),
            phone: parsed.phone || (data ? data.phone : ''),
            flat: parsed.flat || (data ? data.flat : ''),
            street: parsed.street || (data ? data.street : ''),
            landmark: parsed.landmark || (data ? data.landmark : ''),
            instructions: parsed.instructions || (data ? data.instructions : 'Leave at door & ring bell')
          };
        }
      }
    } catch (e) {}
  }

  // 6. Check recent order
  if (!data || !data.flat) {
    try {
      const orders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
      if (orders.length > 0 && orders[0].customer) {
        const parsed = normalizeCustomerData(orders[0].customer);
        if (parsed && (parsed.flat || parsed.name)) {
          data = {
            name: parsed.name || (data ? data.name : ''),
            phone: parsed.phone || (data ? data.phone : ''),
            flat: parsed.flat || (data ? data.flat : ''),
            street: parsed.street || (data ? data.street : ''),
            landmark: parsed.landmark || (data ? data.landmark : ''),
            instructions: parsed.instructions || (data ? data.instructions : 'Leave at door & ring bell')
          };
        }
      }
    } catch (e) {}
  }

  if (!data) return;

  const nameEl = document.getElementById('addr-name');
  const phoneEl = document.getElementById('addr-phone');
  const flatEl = document.getElementById('addr-flat');
  const streetEl = document.getElementById('addr-street');
  const landmarkEl = document.getElementById('addr-landmark');
  const notesEl = document.getElementById('addr-notes');

  if (nameEl && data.name) nameEl.value = data.name;
  if (phoneEl && data.phone) phoneEl.value = data.phone;
  if (flatEl && data.flat) flatEl.value = data.flat;
  if (streetEl && data.street) streetEl.value = data.street;
  if (landmarkEl && data.landmark) landmarkEl.value = data.landmark;
  if (notesEl && data.instructions) notesEl.value = data.instructions;

  state.deliveryAddress = {
    name: (nameEl && nameEl.value ? nameEl.value.trim() : '') || data.name || state.deliveryAddress.name || '',
    phone: (phoneEl && phoneEl.value ? phoneEl.value.trim() : '') || data.phone || state.deliveryAddress.phone || '',
    flat: (flatEl && flatEl.value ? flatEl.value.trim() : '') || data.flat || state.deliveryAddress.flat || '',
    street: (streetEl && streetEl.value ? streetEl.value.trim() : '') || data.street || state.deliveryAddress.street || '',
    landmark: (landmarkEl && landmarkEl.value ? landmarkEl.value.trim() : '') || data.landmark || state.deliveryAddress.landmark || '',
    instructions: (notesEl && notesEl.value ? notesEl.value.trim() : '') || data.instructions || state.deliveryAddress.instructions || 'Leave at door & ring bell'
  };

  const badgeEl = document.querySelector('#address-section-drawer .text-green-700');
  if (badgeEl && data.name && data.flat) {
    badgeEl.innerHTML = `✓ Auto-Saved for <strong>${escapeHtml(data.name.split(' ')[0])}</strong>`;
  }
}

// Load configuration and data from storage
function loadConfigAndData() {
  state.config = typeof getStoreConfig === 'function' ? getStoreConfig() : {};
  state.products = typeof getStoredProducts === 'function' ? getStoredProducts() : [];
  if (!Array.isArray(state.products) || state.products.length === 0) {
    if (typeof DEFAULT_PRODUCTS !== 'undefined' && Array.isArray(DEFAULT_PRODUCTS)) {
      state.products = DEFAULT_PRODUCTS;
    }
  }
  
  if (state.config.payment && state.config.payment.defaultMethod) {
    state.selectedPaymentMethod = state.config.payment.defaultMethod;
  }

  // Load saved cart
  try {
    const savedCart = localStorage.getItem('Rasoee_cart');
    if (savedCart) state.cart = JSON.parse(savedCart);
  } catch (e) {
    state.cart = {};
  }

  // Load current logged-in customer profile
  try {
    const savedUser = localStorage.getItem('Rasoee_current_user');
    if (savedUser) {
      state.currentUser = normalizeCustomerData(JSON.parse(savedUser));
      if (state.currentUser) {
        state.deliveryAddress = {
          name: state.currentUser.name || '',
          phone: state.currentUser.phone || '',
          flat: state.currentUser.flat || '',
          street: state.currentUser.street || '',
          landmark: state.currentUser.landmark || '',
          instructions: state.currentUser.instructions || 'Leave at door & ring bell'
        };

        // Cross-device cart sync: pull cloud cart for logged-in user
        if (state.currentUser.phone && typeof fetchCartFromCloud === 'function') {
          fetchCartFromCloud(state.currentUser.phone).then(cloudCart => {
            if (cloudCart && typeof cloudCart === 'object') {
              const localCart = state.cart || {};
              const merged = { ...cloudCart };
              for (const [k, v] of Object.entries(localCart)) {
                merged[k] = Math.max(merged[k] || 0, v);
              }
              state.cart = merged;
              localStorage.setItem('Rasoee_cart', JSON.stringify(state.cart));
              refreshAllCartButtons();
              updateCartUI();
              syncCartToCloud(state.currentUser.phone, state.cart);
            }
          }).catch(() => {});
        }
      }
    }
  } catch (e) {
    state.currentUser = null;
  }

  // Load saved address
  try {
    const savedAddress = localStorage.getItem('Rasoee_address');
    if (savedAddress) {
      const parsedAddr = normalizeCustomerData(JSON.parse(savedAddress));
      if (parsedAddr) {
        state.deliveryAddress = { ...state.deliveryAddress, ...parsedAddr };
      }
    } else if (state.currentUser && Array.isArray(state.currentUser.savedAddresses) && state.currentUser.savedAddresses.length > 0) {
      state.deliveryAddress = state.currentUser.savedAddresses.find(a => a.isDefault) || state.currentUser.savedAddresses[0];
      state.selectedAddressId = state.deliveryAddress.id;
    }
  } catch (e) {
    // defaults
  }

  updateHeaderUserUI();
  populateAddressFormInputs();
  renderSelectedAddressInDrawer();
  updateCheckoutButtonText();

  // Multi-device Cloud lookup: if logged-in customer is missing address or name, pull from Cloud RTDB
  if (state.currentUser && state.currentUser.phone && typeof fetchCustomerFromCloud === 'function') {
    fetchCustomerFromCloud(state.currentUser.phone).then(cloudCust => {
      if (cloudCust && (cloudCust.flat || cloudCust.street || cloudCust.name || cloudCust.savedAddresses)) {
        const normalized = normalizeCustomerData(cloudCust);
        if (normalized) {
          state.currentUser = { ...state.currentUser, ...normalized };
          if (Array.isArray(normalized.savedAddresses) && normalized.savedAddresses.length > 0) {
            state.currentUser.savedAddresses = normalized.savedAddresses;
            if (!state.deliveryAddress || (!state.deliveryAddress.flat && !state.deliveryAddress.street)) {
              state.deliveryAddress = normalized.savedAddresses.find(a => a.isDefault) || normalized.savedAddresses[0];
              state.selectedAddressId = state.deliveryAddress.id;
            }
          }
          localStorage.setItem('Rasoee_current_user', JSON.stringify(state.currentUser));
          if (state.deliveryAddress) {
            localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress));
          }
          populateAddressFormInputs(normalized);
          renderSelectedAddressInDrawer();
          updateCheckoutButtonText();
          updateHeaderUserUI();
        }
      }
    }).catch(e => console.warn("Background customer sync check error", e));
  }

  // Proactively back up all local customers from users registry & order records to Cloud RTDB
  if (typeof syncAllLocalCustomersToCloud === 'function') {
    syncAllLocalCustomersToCloud().catch(() => {});
  }

  // Apply branding
  applyBranding();
  renderBanners();
  renderAnnouncement();

  if (state.config?.deliveryZone?.googleMapsApiKey) {
    loadGoogleMapsPlacesSDK(state.config.deliveryZone.googleMapsApiKey);
  }

  // Async direct cloud sync pull for config, banners and catalog
  if (typeof fetchConfigFromCloud === 'function') {
    fetchConfigFromCloud().then(cfg => {
      if (cfg) {
        state.config = cfg;
        applyBranding();
        renderAnnouncement();
        renderBanners();
        updateCheckoutButtonText();
        if (cfg.deliveryZone?.googleMapsApiKey) {
          loadGoogleMapsPlacesSDK(cfg.deliveryZone.googleMapsApiKey);
        }
      }
    }).catch(() => {});
  }
  if (typeof fetchBannersFromCloud === 'function') {
    fetchBannersFromCloud().then(() => {
      renderBanners();
    }).catch(() => {});
  }
  if (typeof syncFromCloud === 'function') {
    syncFromCloud().then(() => {
      state.config = typeof getStoreConfig === 'function' ? getStoreConfig() : {};
      state.products = typeof getStoredProducts === 'function' ? getStoredProducts() : [];
      applyBranding();
      renderBanners();
      renderAnnouncement();
      renderCategories();
      renderProducts();
    }).catch(e => console.warn("Cloud sync check error", e));
  }

  // Direct multi-device live product catalog sync from Firebase RTDB
  startLiveCatalogSync();
}

// Continuous Multi-Device Realtime Catalog, Config & Image Sync
function startLiveCatalogSync() {
  const syncCatalog = async () => {
    try {
      // 1. Check live config, categories and banners
      if (typeof fetchConfigFromCloud === 'function') {
        const cloudCfg = await fetchConfigFromCloud();
        if (cloudCfg) {
          state.config = cloudCfg;
          renderBanners();
          renderAnnouncement();
          applyBranding();
        }
      }
      if (typeof fetchCategoriesFromCloud === 'function') {
        const cloudCats = await fetchCategoriesFromCloud();
        if (cloudCats && Array.isArray(cloudCats) && cloudCats.length > 0) {
          renderCategories();
        }
      }
      if (typeof fetchBannersFromCloud === 'function') {
        await fetchBannersFromCloud();
        renderBanners();
      }
    } catch (err) {}

    try {
      // 1. Lightweight 30-byte version check before downloading full 110 KB catalog
      const localVersion = localStorage.getItem("rasoee_catalog_version") || '';
      let shouldFetchFullCatalog = true;

      try {
        const vRes = await fetch("https://rasoee-fresh-default-rtdb.asia-southeast1.firebasedatabase.app/store_live_data/catalog_version.json");
        if (vRes.ok) {
          const vData = await vRes.json();
          const cloudVersion = typeof vData === 'object' && vData !== null ? String(vData.updatedAt || '') : String(vData || '');
          if (cloudVersion && localVersion && cloudVersion === localVersion && Array.isArray(state.products) && state.products.length > 0) {
            // Version has NOT changed and products are already in memory/cache! Skip downloading 110 KB catalog!
            shouldFetchFullCatalog = false;
          }
        }
      } catch (ve) {}

      if (!shouldFetchFullCatalog) return;

      const res = await fetch("https://rasoee-fresh-default-rtdb.asia-southeast1.firebasedatabase.app/store_live_data/products.json");
      if (!res.ok) return;
      const cloudProducts = await res.json();
      if (Array.isArray(cloudProducts) && cloudProducts.length > 0) {
        cloudProducts.forEach(p => {
          if (p.image && typeof normalizeImageUrl === 'function') {
            p.image = normalizeImageUrl(p.image);
          }
          if ((p.id === 'prod-59' || p.id === 'prod-591' || p.name === 'Allu Paan') && (!p.image || p.image.includes('photo-1540420773420') || p.image.includes('drive.google.com/file/d/') || p.image.includes('thumbnail?id='))) {
            p.image = 'https://lh3.googleusercontent.com/d/1a3iYdVtj-nfKt9fZlPW58k2G9nQTzCLO=w400';
          }
        });

        // Determine if images, prices, names, stock, or items changed
        const currentSig = (state.products || []).map(p => `${p.id}:${p.name}:${p.price}:${p.image ? (p.image.startsWith('data:') ? p.image.slice(-30) : p.image) : ''}:${p.inStock}:${p.enabled !== false}`).join('|');
        const newSig = cloudProducts.map(p => `${p.id}:${p.name}:${p.price}:${p.image ? (p.image.startsWith('data:') ? p.image.slice(-30) : p.image) : ''}:${p.inStock}:${p.enabled !== false}`).join('|');

        if (currentSig !== newSig || (state.products || []).length !== cloudProducts.length) {
          state.products = cloudProducts;
          try {
            localStorage.removeItem("raosee_fresh_products");
            localStorage.removeItem("Rasoee_products");
            localStorage.setItem("rasoee_fresh_products", JSON.stringify(cloudProducts));
          } catch (e) {
            console.warn("Could not write products to localStorage (quota exceeded)", e);
          }
          if (typeof saveToIndexedDB === 'function') {
            saveToIndexedDB("rasoee_fresh_products", cloudProducts);
          }
          renderProducts();
        }

        // Record latest cloud version to skip redundant downloads on future visits
        try {
          const vRes = await fetch("https://rasoee-fresh-default-rtdb.asia-southeast1.firebasedatabase.app/store_live_data/catalog_version.json");
          if (vRes.ok) {
            const vData = await vRes.json();
            const cloudVersion = typeof vData === 'object' && vData !== null ? String(vData.updatedAt || '') : String(vData || '');
            if (cloudVersion) localStorage.setItem("rasoee_catalog_version", cloudVersion);
          }
        } catch (ve) {}
      }
    } catch (e) {
      console.warn("Catalog sync error:", e);
    }
  };

  // Immediate sync ONCE on site visit
  syncCatalog();

  // No repeating background intervals: Only check if customer returns to tab after at least 15 minutes
  let lastCatalogSyncTime = Date.now();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (Date.now() - lastCatalogSyncTime > 15 * 60 * 1000)) {
        lastCatalogSyncTime = Date.now();
        syncCatalog();
      }
    });
  }
}

function applyBranding() {
  const cfg = state.config || {};

  const storeNameEls = document.querySelectorAll('.js-store-name');
  storeNameEls.forEach(el => el.textContent = cfg.storeName || 'Rasoee Fresh');

  const companyNameEls = document.querySelectorAll('.js-company-name');
  companyNameEls.forEach(el => el.textContent = cfg.companyName || cfg.storeName || 'Rasoee Fresh Retail Pvt Ltd');

  const outletNameEls = document.querySelectorAll('.js-outlet-name');
  outletNameEls.forEach(el => el.textContent = cfg.outletName || 'Main Store Outlet');

  const outletAddrEls = document.querySelectorAll('.js-outlet-address');
  outletAddrEls.forEach(el => el.textContent = cfg.storeAddress || (cfg.outletName || 'Store Outlet'));

  const gstinEls = document.querySelectorAll('.js-store-gstin');
  gstinEls.forEach(el => el.textContent = cfg.gstin || '29ABCDE1234F1Z5');

  const fssaiEls = document.querySelectorAll('.js-store-fssai');
  fssaiEls.forEach(el => el.textContent = cfg.fssaiNumber || '11223344000123');

  const taglineEls = document.querySelectorAll('.js-store-tagline');
  taglineEls.forEach(el => el.textContent = cfg.tagline || 'Farm Fresh Groceries Delivered to Your Doorstep');

  const outletCodeEls = document.querySelectorAll('.js-outlet-code');
  outletCodeEls.forEach(el => el.textContent = cfg.outletCode || 'RF-STORE-01');

  const emailEls = document.querySelectorAll('.js-store-email');
  emailEls.forEach(el => el.textContent = cfg.email || 'support@Rasoeefresh.com');

  // Handle Logo display
  const logoEls = document.querySelectorAll('.js-store-logo');
  logoEls.forEach(el => {
    if (cfg.logoUrl) {
      el.innerHTML = `<img src="${cfg.logoUrl}" alt="${escapeHtml(cfg.storeName || 'Logo')}" class="w-full h-full object-contain rounded-2xl" onerror="this.onerror=null; this.parentElement.innerHTML='${cfg.logoEmoji || '🛒'}';" />`;
    } else {
      el.innerHTML = cfg.logoEmoji || '🛒';
    }
  });

  const phoneEls = document.querySelectorAll('.js-store-phone');
  phoneEls.forEach(el => el.textContent = cfg.supportPhone || '+91 98765 43210');

  const deliveryTimeEls = document.querySelectorAll('.js-delivery-time');
  deliveryTimeEls.forEach(el => el.textContent = cfg.deliveryTimeEstimate || 'Standard');

  const storeStatusBadge = document.getElementById('store-status-badge');
  if (storeStatusBadge) {
    if (cfg.isStoreOpen !== false) {
      storeStatusBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>Store Open (${cfg.openingTime || '06:00 AM'} - ${cfg.closingTime || '11:30 PM'})</span>`;
      storeStatusBadge.className = "flex items-center gap-2 text-xs font-semibold text-gray-600 bg-white px-3 py-1.5 rounded-full border border-gray-200";
    } else {
      storeStatusBadge.innerHTML = `<span class="w-2 h-2 rounded-full bg-red-500 animate-ping"></span><span class="text-red-700 font-bold">Temporarily Paused (High Rush)</span>`;
      storeStatusBadge.className = "flex items-center gap-2 text-xs font-semibold text-red-700 bg-red-50 px-3 py-1.5 rounded-full border border-red-200";
    }
  }
}

// Dynamic Announcement Ticker (Removed from storefront)
function renderAnnouncement() {
  const container = document.getElementById('announcement-ticker');
  if (container) container.remove();
}

// Dynamic Promotional Banners
function renderBanners() {
  const container = document.getElementById('promo-banners-grid');
  if (!container) return;

  if (state.config && state.config.showBanners === false) {
    container.classList.add('hidden');
    return;
  }

  const banners = typeof getStoredBanners === 'function' ? getStoredBanners() : [];
  const activeBanners = banners.filter(b => b.enabled !== false);

  if (activeBanners.length === 0) {
    container.classList.add('hidden');
    return;
  }
  container.classList.remove('hidden');

  container.innerHTML = activeBanners.map(banner => {
    let actionAttr = `onclick="openWhatsAppChat('Hi Rasoee Fresh team, I would like to know more about: ${encodeURIComponent(banner.title)}')"`;
    if (banner.action === 'photo-whatsapp') {
      actionAttr = `onclick="openPhotoOrderWhatsApp()"`;
    } else if (banner.action === 'explore') {
      actionAttr = `onclick="document.getElementById('products-section').scrollIntoView({ behavior: 'smooth' })"`;
    }

    return `
      <div class="bg-gradient-to-br ${banner.gradient || 'from-green-800 to-green-950'} text-white rounded-2xl p-5 sm:p-6 shadow-md relative overflow-hidden flex flex-col justify-between">
        <div class="absolute -right-6 -bottom-6 w-32 h-32 bg-white/10 rounded-full blur-xl pointer-events-none"></div>
        <div>
          ${banner.badge ? `
            <span class="bg-white/20 backdrop-blur-md text-white font-extrabold text-[11px] px-2.5 py-1 rounded-full uppercase tracking-wider inline-block mb-3">
              ${escapeHtml(banner.badge)}
            </span>
          ` : ''}
          <h2 class="text-xl sm:text-2xl font-black leading-tight mb-1">
            ${escapeHtml(banner.title)}
          </h2>
          <p class="text-xs sm:text-sm text-white/90 mb-4">
            ${escapeHtml(banner.subtitle || '')}
          </p>
        </div>
        <div class="flex items-center justify-between gap-2 mt-auto pt-2">
          ${banner.footerText ? `
            <span class="text-xs font-bold text-white/80">${escapeHtml(banner.footerText)}</span>
          ` : '<span></span>'}
          ${banner.btnText ? `
            <button ${actionAttr} class="bg-white text-gray-900 hover:bg-gray-100 px-4 py-2 rounded-xl font-bold text-xs shadow-sm flex items-center gap-1 active:scale-95 transition-all">
              <span>${escapeHtml(banner.btnText)}</span>
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

// Category List
function renderCategories() {
  const container = document.getElementById('category-pills');
  if (!container) return;

  const categories = typeof getStoredCategories === 'function' ? getStoredCategories() : [];
  const activeCategories = (Array.isArray(categories) && categories.length > 0) ? categories.filter(c => c.enabled !== false) : [];

  // If the active category is no longer valid, reset to 'all' so items always display
  if (state.activeCategory !== 'all' && !activeCategories.some(c => c.id === state.activeCategory)) {
    state.activeCategory = 'all';
  }

  container.innerHTML = activeCategories.map(cat => {
    const isActive = state.activeCategory === cat.id;
    return `
      <button 
        onclick="selectCategory('${cat.id}')"
        class="flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 shadow-sm ${
          isActive 
            ? 'bg-[#0C831F] text-white shadow-green-200' 
            : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'
        }"
      >
        <span class="text-base">${cat.icon || '🛒'}</span>
        <span>${cat.label}</span>
      </button>
    `;
  }).join('');
}

function selectCategory(catId) {
  state.activeCategory = catId;
  renderCategories();
  renderProducts();
  
  const grid = document.getElementById('products-section');
  if (grid) {
    grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// Render Products Grid
function renderProducts() {
  const grid = document.getElementById('product-grid');
  const countBadge = document.getElementById('products-count');
  if (!grid) return;

  // Ensure products list is never empty if DEFAULT_PRODUCTS is loaded
  if (!Array.isArray(state.products) || state.products.length === 0) {
    if (typeof getStoredProducts === 'function') {
      state.products = getStoredProducts();
    }
    if ((!Array.isArray(state.products) || state.products.length === 0) && typeof DEFAULT_PRODUCTS !== 'undefined') {
      state.products = DEFAULT_PRODUCTS;
    }
  }

  let filtered = state.products || [];

  // Filter by category with smart alias & compound matcher
  if (state.activeCategory && state.activeCategory !== 'all') {
    const matcher = typeof matchesCategoryFilter === 'function' ? matchesCategoryFilter : (window.matchesCategoryFilter || null);
    if (matcher) {
      filtered = filtered.filter(p => matcher(p, state.activeCategory));
    } else {
      const cat = String(state.activeCategory).toLowerCase().trim();
      filtered = filtered.filter(p => {
        const pCat = String(p.category || '').toLowerCase().trim();
        const pLabel = String(p.categoryLabel || '').toLowerCase().trim();
        if (pCat === cat) return true;
        if (cat.includes('vegetable') || cat.includes('fruit')) {
          return pCat === 'fresh-vegetables' || pCat === 'fresh-fruits' || pCat === 'leafy-greens' || pCat.includes('vegetable') || pCat.includes('fruit');
        }
        return pCat.includes(cat) || pLabel.includes(cat);
      });
    }
  }

  // Filter by search query
  if (state.searchQuery && state.searchQuery.trim() !== '') {
    const q = state.searchQuery.toLowerCase().trim();
    filtered = filtered.filter(p => 
      (p.name && p.name.toLowerCase().includes(q)) || 
      (p.categoryLabel && p.categoryLabel.toLowerCase().includes(q)) ||
      (p.tag && p.tag.toLowerCase().includes(q))
    );
  }

  if (countBadge) {
    countBadge.textContent = `${filtered.length} products available`;
  }

  if (filtered.length === 0) {
    const hasSearch = Boolean(state.searchQuery && state.searchQuery.trim() !== '');
    const emptySubtext = hasSearch 
      ? `We couldn't find anything matching "${state.searchQuery}". Would you like us to arrange it via WhatsApp?`
      : `No items currently listed in this specific category aisle. Tap 'All Items' to view our complete fresh supermarket catalog.`;
    const whatsappQuery = hasSearch ? state.searchQuery : (state.activeCategory || 'fresh grocery items');
    const waAskMsg = typeof renderWhatsAppTemplate === 'function'
      ? renderWhatsAppTemplate('outOfStockInquiry', { query: whatsappQuery })
      : `Hi Rasoee Fresh team, do you have ${whatsappQuery} available?`;

    grid.innerHTML = `
      <div class="col-span-full py-16 text-center">
        <div class="w-20 h-20 mx-auto mb-4 bg-amber-50 rounded-full flex items-center justify-center text-3xl">🔍</div>
        <h3 class="text-lg font-bold text-gray-800 mb-1">No products found</h3>
        <p class="text-sm text-gray-500 max-w-sm mx-auto mb-5">${emptySubtext}</p>
        <button onclick="openWhatsAppChat('${escapeHtml(waAskMsg).replace(/'/g, "\\'")}')" class="inline-flex items-center gap-2 bg-[#25D366] hover:bg-[#20ba59] text-white px-5 py-2.5 rounded-xl font-semibold text-sm shadow-md transition-transform active:scale-95">
          <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24"><path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.006c.106.005.249-.04.39.299.144.347.491 1.2.534 1.287.043.087.072.188.014.303-.058.116-.087.188-.173.289l-.26.303c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86.173.086.275.072.376-.044.101-.116.433-.506.549-.68.116-.173.231-.144.39-.086s1.011.477 1.184.564.289.13.332.202c.045.072.045.419-.099.824z"/></svg>
          Ask on WhatsApp
        </button>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(product => {
    const qty = state.cart[product.id] || 0;
    const discount = Math.round(((product.mrp - product.price) / product.mrp) * 100);
    const isOutOfStock = product.inStock === false;
    const imgUrl = typeof normalizeImageUrl === 'function' ? normalizeImageUrl(product.image) : (product.image || '');

    return `
      <div class="bg-white rounded-2xl border border-gray-100 p-3 sm:p-4 flex flex-col justify-between hover:shadow-lg transition-all duration-300 relative group ${isOutOfStock ? 'opacity-80' : ''}">
        <!-- Tag / Discount badge -->
        <div class="flex items-center justify-between gap-1 mb-2">
          ${discount > 0 ? `
            <span class="bg-blue-50 text-blue-700 text-[11px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider">
              ${discount}% OFF
            </span>
          ` : '<span></span>'}
          ${isOutOfStock ? `
            <span class="bg-rose-50 text-rose-700 text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
              Out of Stock
            </span>
          ` : `
            <span class="text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md flex items-center gap-1 font-bold">
              🥬 Fresh Stock
            </span>
          `}
        </div>

        <!-- Product Image -->
        <div class="relative w-full aspect-square mb-2.5 overflow-hidden rounded-2xl bg-white border border-gray-100 flex items-center justify-center p-2.5 group-hover:border-green-200 transition-colors">
          <img 
            src="${imgUrl}" 
            alt="${escapeHtml(product.name)}"
            loading="lazy"
            class="max-w-full max-h-full object-contain mx-auto group-hover:scale-105 transition-transform duration-300 ${isOutOfStock ? 'grayscale opacity-60' : ''}"
            onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&auto=format&fit=crop&q=80'"
          />
          ${product.tag ? `
            <span class="absolute bottom-1.5 left-1.5 bg-black/60 backdrop-blur-md text-white text-[10px] font-medium px-2 py-0.5 rounded-full">
              ${product.tag}
            </span>
          ` : ''}
          ${isOutOfStock ? `
            <div class="absolute inset-0 bg-black/30 backdrop-blur-[1px] flex items-center justify-center">
              <span class="bg-rose-600 text-white font-black text-xs px-3 py-1 rounded-full uppercase shadow">Sold Out</span>
            </div>
          ` : ''}
        </div>

        <!-- Title & Unit -->
        <div class="flex-1 flex flex-col mb-3">
          <h4 class="font-semibold text-gray-800 text-sm sm:text-base leading-snug line-clamp-2 mb-1" title="${escapeHtml(product.name)}">
            ${escapeHtml(product.name)}
          </h4>
          <span class="text-xs text-gray-500 font-medium">${product.unit}</span>
        </div>

        <!-- Price & Add Button -->
        <div class="flex items-center justify-between pt-2 border-t border-gray-50 mt-auto">
          <div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-base sm:text-lg font-bold text-gray-900">₹${product.price}</span>
              ${product.mrp > product.price ? `
                <span class="text-xs text-gray-400 line-through">₹${product.mrp}</span>
              ` : ''}
            </div>
          </div>

          <!-- Add / Qty Controller -->
          <div id="btn-container-${product.id}">
            ${isOutOfStock ? `
              <span class="text-[11px] font-black text-rose-600 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl cursor-not-allowed inline-block">
                Out of Stock
              </span>
            ` : renderCartButton(product.id, qty)}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderCartButton(productId, qty) {
  if (qty > 0) {
    return `
      <div class="inline-flex items-center bg-[#0C831F] text-white rounded-xl shadow-sm px-1 py-0.5 text-sm font-bold">
        <button 
          onclick="updateCartItem('${productId}', -1)"
          aria-label="Decrease quantity"
          class="w-7 h-7 flex items-center justify-center hover:bg-black/10 rounded-lg active:scale-90 transition-transform"
        >
          -
        </button>
        <span class="px-2 text-xs sm:text-sm font-bold min-w-[20px] text-center">${qty}</span>
        <button 
          onclick="updateCartItem('${productId}', 1)"
          aria-label="Increase quantity"
          class="w-7 h-7 flex items-center justify-center hover:bg-black/10 rounded-lg active:scale-90 transition-transform"
        >
          +
        </button>
      </div>
    `;
  }

  return `
    <button 
      onclick="updateCartItem('${productId}', 1)"
      class="bg-green-50 hover:bg-[#0C831F] text-[#0C831F] hover:text-white border border-[#0C831F]/30 hover:border-[#0C831F] px-4 py-1.5 rounded-xl font-bold text-xs sm:text-sm uppercase tracking-wider transition-all duration-200 active:scale-95 shadow-sm"
    >
      ADD
    </button>
  `;
}

// Cart Item Updates
function updateCartItem(productId, delta) {
  if (delta > 0) {
    const product = state.products.find(p => p.id === productId);
    if (product && product.inStock === false) {
      alert(`Sorry, "${product.name}" is currently out of stock.`);
      return;
    }
  }

  const current = state.cart[productId] || 0;
  const newQty = Math.max(0, current + delta);

  if (newQty === 0) {
    delete state.cart[productId];
  } else {
    state.cart[productId] = newQty;
  }

  localStorage.setItem('Rasoee_cart', JSON.stringify(state.cart));

  if (state.currentUser && state.currentUser.phone && typeof syncCartToCloud === 'function') {
    syncCartToCloud(state.currentUser.phone, state.cart);
  }

  const btnContainer = document.getElementById(`btn-container-${productId}`);
  if (btnContainer) {
    btnContainer.innerHTML = renderCartButton(productId, newQty);
  }

  updateCartUI();
}

// Currency rounding helper (prevents floating-point artifacts like 30.299999999999997)
function roundMoney(val) {
  const n = Number(val);
  if (isNaN(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// Cart Calculations
function getCartSummary() {
  let subtotal = 0;
  let totalMrp = 0;
  let itemCount = 0;
  const items = [];

  for (const [id, qty] of Object.entries(state.cart)) {
    const product = state.products.find(p => p.id === id);
    if (product && qty > 0) {
      const unitPrice = Number(product.price) || 0;
      const unitMrp = Number(product.mrp || product.price) || 0;
      const lineTotal = roundMoney(unitPrice * qty);
      subtotal = roundMoney(subtotal + lineTotal);
      totalMrp = roundMoney(totalMrp + roundMoney(unitMrp * qty));
      itemCount += qty;
      items.push({ product, qty, total: lineTotal });
    }
  }

  const freeDeliveryThreshold = Number(state.config.freeDeliveryThreshold) || 199;
  const standardDeliveryFee = Number(state.config.standardDeliveryFee) || 25;
  const isFreeDelivery = subtotal >= freeDeliveryThreshold || subtotal === 0;
  const deliveryFee = isFreeDelivery ? 0 : standardDeliveryFee;
  const handlingFee = 0;
  const savings = roundMoney(Math.max(0, totalMrp - subtotal));
  const grandTotal = roundMoney(subtotal + deliveryFee + (Number(state.tipAmount) || 0));

  return {
    items,
    itemCount,
    subtotal,
    totalMrp,
    deliveryFee,
    isFreeDelivery,
    freeDeliveryThreshold,
    amountNeededForFreeDelivery: roundMoney(Math.max(0, freeDeliveryThreshold - subtotal)),
    handlingFee: 0,
    tip: Number(state.tipAmount) || 0,
    savings,
    grandTotal
  };
}

// Update Cart Badge, Floating Bar & Slide Drawer
function updateCartUI() {
  const summary = getCartSummary();

  // Floating Cart Bar (Mobile)
  const floatingBar = document.getElementById('mobile-cart-bar');
  if (floatingBar) {
    if (summary.itemCount > 0) {
      floatingBar.classList.remove('translate-y-full', 'opacity-0', 'pointer-events-none');
      floatingBar.classList.add('translate-y-0', 'opacity-100');
      
      const countEl = document.getElementById('mobile-cart-count');
      const totalEl = document.getElementById('mobile-cart-total');
      if (countEl) countEl.textContent = `${summary.itemCount} ${summary.itemCount === 1 ? 'ITEM' : 'ITEMS'}`;
      if (totalEl) totalEl.textContent = `₹${summary.grandTotal}`;
    } else {
      floatingBar.classList.add('translate-y-full', 'opacity-0', 'pointer-events-none');
      floatingBar.classList.remove('translate-y-0', 'opacity-100');
    }
  }

  // Adjust floating WhatsApp container to prevent overlapping mobile cart bar
  const waContainer = document.getElementById('floating-whatsapp-container');
  if (waContainer) {
    if (summary.itemCount > 0 && window.innerWidth < 768) {
      waContainer.style.bottom = '8.5rem';
    } else {
      waContainer.style.bottom = '';
    }
  }

  // Header Cart Button Badge
  const headerBadges = document.querySelectorAll('.js-header-cart-count');
  headerBadges.forEach(badge => {
    badge.textContent = summary.itemCount;
    badge.style.display = summary.itemCount > 0 ? 'inline-flex' : 'none';
  });

  const headerTotal = document.querySelector('.js-header-cart-total');
  if (headerTotal) {
    headerTotal.textContent = summary.itemCount > 0 ? `₹${summary.grandTotal}` : 'My Cart';
  }

  renderCartDrawerContent(summary);
}

// Select Payment Method in Drawer (Cash / UPI on Delivery Default)
function selectPaymentMethod(method = 'cod') {
  state.selectedPaymentMethod = 'cod';
  
  const el = document.getElementById('pay-opt-cod');
  const radio = document.getElementById('radio-cod');
  if (el) {
    el.classList.add('border-green-600', 'bg-green-50/70');
    el.classList.remove('border-gray-200', 'bg-white');
  }
  if (radio) radio.checked = true;

  updateCheckoutButtonText();
}

// ================= 5 KM DELIVERY BARRIER & ZONE VALIDATION =================
function validateDeliveryZone() {
  const cfg = state.config?.deliveryZone || { 
    maxRadiusKm: 5.0, 
    storeCoordinates: { lat: 0, lng: 0 }
  };
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 0;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 0;
  const maxRadius = parseFloat(cfg.maxRadiusKm) || 5.0;
  const storeLabel = cfg.outletName || cfg.storeName || 'our store';

  // If store coordinates not configured yet, allow delivery with default notice
  if (storeLat === 0 && storeLng === 0) {
    return {
      isWithin: true,
      distanceKm: null,
      maxRadius,
      method: 'default',
      message: `📍 Outlet Delivery Zone: Limited to ${maxRadius} km from ${storeLabel}.`
    };
  }

  // 1. Direct GPS Location check if detected
  if (state.userGpsCoords && state.userGpsCoords.lat && state.userGpsCoords.lng) {
    const dist = typeof calculateDistanceKm === 'function' 
      ? calculateDistanceKm(storeLat, storeLng, state.userGpsCoords.lat, state.userGpsCoords.lng)
      : 0;
    const isWithin = dist <= maxRadius;
    return {
      isWithin,
      distanceKm: dist,
      maxRadius,
      method: 'gps',
      message: isWithin 
        ? `📍 GPS Location: ${dist} km away (Within ${maxRadius} km delivery zone)`
        : `🚫 GPS Location is ${dist} km away. We deliver strictly within ${maxRadius} km of ${storeLabel}.`
    };
  }

  // 2. Check selected delivery address coordinates
  const addressObj = state.deliveryAddress || {};
  if (addressObj.lat && addressObj.lng) {
    const dist = typeof calculateDistanceKm === 'function'
      ? calculateDistanceKm(storeLat, storeLng, addressObj.lat, addressObj.lng)
      : 0;
    const isWithin = dist <= maxRadius;
    return {
      isWithin,
      distanceKm: dist,
      maxRadius,
      method: 'address_coords',
      message: isWithin 
        ? `📍 Delivery Location: ${dist} km away (Within ${maxRadius} km delivery zone)`
        : `🚫 Delivery Location is ${dist} km away. We deliver strictly within ${maxRadius} km of ${storeLabel}.`
    };
  }

  return {
    isWithin: true,
    distanceKm: addressObj.distanceKm || null,
    maxRadius,
    method: 'default',
    message: `📍 Outlet Delivery Zone: Limited to ${maxRadius} km from ${storeLabel}.`
  };
}

// GPS Auto-Detection handler for customers
function detectUserGpsLocation() {
  const btn = document.getElementById('btn-detect-gps');
  if (btn) btn.innerHTML = `<span>⏳ Detecting...</span>`;

  if (!navigator.geolocation) {
    alert("Geolocation is not supported by your browser or device.");
    if (btn) btn.innerHTML = `<span>📍 Auto-Detect</span>`;
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;
      state.userGpsCoords = { lat, lng };

      const cfg = state.config?.deliveryZone || { maxRadiusKm: 5.0, storeCoordinates: { lat: 0, lng: 0 } };
      const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 0;
      const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 0;
      const dist = (storeLat !== 0 && storeLng !== 0 && typeof calculateDistanceKm === 'function')
        ? calculateDistanceKm(storeLat, storeLng, lat, lng)
        : 0;

      if (btn) {
        if (storeLat === 0 && storeLng === 0) {
          btn.innerHTML = `<span class="text-emerald-700 font-bold">✓ Location Set</span>`;
        } else if (dist <= (cfg.maxRadiusKm || 5.0)) {
          btn.innerHTML = `<span class="text-emerald-700 font-bold">✓ ${dist} km (In Zone)</span>`;
        } else {
          btn.innerHTML = `<span class="text-rose-700 font-bold">✕ ${dist} km (Out of Zone)</span>`;
        }
      }

      updateCheckoutButtonText();
    },
    (err) => {
      console.warn("GPS detection error:", err);
      alert("Unable to detect GPS position. Please check browser location permissions or drop a pin on the map.");
      if (btn) btn.innerHTML = `<span>📍 Auto-Detect</span>`;
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
  );
}

// ================= INTERACTIVE DUAL-MODE MAP ENGINE & BLINKIT/ZEPTO ADDRESS PICKER =================
// Mode 1: True Native Google Maps JavaScript API (new google.maps.Map with vector roadmap, satellite, Google Places Autocomplete & POIs)
// Mode 2: Interactive Leaflet Engine with high-resolution Google Roadmap & Satellite Tiles (Zero-configuration instant fallback)
let googleMap = null;
let googleMarker = null;
let googleCircle = null;
let googleAutocomplete = null;
let isNativeGoogleMap = false;

let deliveryMap = null;
let deliveryMarker = null;
let deliveryCircle = null;
let currentMapCoords = { lat: 0, lng: 0 };
let currentRecipientType = 'self';
let currentAddressTag = 'Home';
let currentMapTileType = 'roadmap'; // 'roadmap' | 'satellite'
let googleRoadmapLayer = null;
let googleSatelliteLayer = null;
let isGoogleMapsSDKLoading = false;

// Unified map pan helper that works seamlessly with both Google Maps and Leaflet
function panMapTo(lat, lng, zoom = 16) {
  const finalLat = parseFloat(lat) || 18.455585;
  const finalLng = parseFloat(lng) || 73.873529;
  if (isNativeGoogleMap && googleMap) {
    try {
      googleMap.panTo({ lat: finalLat, lng: finalLng });
      if (zoom) googleMap.setZoom(zoom);
      return;
    } catch (e) {}
  }
  if (deliveryMap) {
    try {
      deliveryMap.flyTo([finalLat, finalLng], zoom || 16, { animate: true, duration: 1.2 });
    } catch (e) {}
  }
}

// Unified marker position setter that updates current coordinates and distance badge
function setMarkerPosition(lat, lng) {
  const finalLat = parseFloat(lat) || 18.455585;
  const finalLng = parseFloat(lng) || 73.873529;
  currentMapCoords = { lat: finalLat, lng: finalLng };

  if (isNativeGoogleMap && googleMarker) {
    try {
      googleMarker.setPosition({ lat: finalLat, lng: finalLng });
    } catch (e) {}
  }
  if (deliveryMarker) {
    try {
      deliveryMarker.setLatLng([finalLat, finalLng]);
    } catch (e) {}
  }
  updateMapDistanceBadge(finalLat, finalLng);
}

// Map Tile / View Switcher (Google Roadmap vs Google Satellite)
function switchMapTileLayer(type) {
  currentMapTileType = type;
  const btnMap = document.getElementById('btn-tile-map');
  const btnSat = document.getElementById('btn-tile-sat');

  if (type === 'satellite') {
    if (btnMap) btnMap.className = "px-2 py-1 rounded-lg text-gray-700 hover:text-gray-900 cursor-pointer transition-all";
    if (btnSat) btnSat.className = "px-2 py-1 rounded-lg bg-emerald-600 text-white font-extrabold cursor-pointer transition-all shadow-xs";

    if (isNativeGoogleMap && googleMap && window.google?.maps?.MapTypeId) {
      googleMap.setMapTypeId(google.maps.MapTypeId.HYBRID);
    } else if (deliveryMap) {
      if (googleRoadmapLayer && deliveryMap.hasLayer(googleRoadmapLayer)) deliveryMap.removeLayer(googleRoadmapLayer);
      if (googleSatelliteLayer && !deliveryMap.hasLayer(googleSatelliteLayer)) deliveryMap.addLayer(googleSatelliteLayer);
    }
  } else {
    if (btnSat) btnSat.className = "px-2 py-1 rounded-lg text-gray-700 hover:text-gray-900 cursor-pointer transition-all";
    if (btnMap) btnMap.className = "px-2 py-1 rounded-lg bg-emerald-600 text-white font-extrabold cursor-pointer transition-all shadow-xs";

    if (isNativeGoogleMap && googleMap && window.google?.maps?.MapTypeId) {
      googleMap.setMapTypeId(google.maps.MapTypeId.ROADMAP);
    } else if (deliveryMap) {
      if (googleSatelliteLayer && deliveryMap.hasLayer(googleSatelliteLayer)) deliveryMap.removeLayer(googleSatelliteLayer);
      if (googleRoadmapLayer && !deliveryMap.hasLayer(googleRoadmapLayer)) deliveryMap.addLayer(googleRoadmapLayer);
    }
  }
}

// Master map initializer (Dual Mode: Native Google Maps or Leaflet Fallback)
function initDeliveryMap(targetLat, targetLng) {
  const container = document.getElementById('delivery-map-picker');
  if (!container) return;

  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 0;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 0;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  // Default coordinate selection
  let initLat = targetLat || (storeLat !== 0 ? storeLat : 18.455585);
  let initLng = targetLng || (storeLng !== 0 ? storeLng : 73.873529);
  currentMapCoords = { lat: initLat, lng: initLng };

  // CHECK: If Google Maps JavaScript API is available, render True Native Google Map!
  if (window.google && window.google.maps && window.google.maps.Map) {
    try {
      if (deliveryMap) {
        deliveryMap.remove();
        deliveryMap = null;
      }
      container.innerHTML = '';

      googleMap = new google.maps.Map(container, {
        center: { lat: initLat, lng: initLng },
        zoom: 16,
        mapTypeId: currentMapTileType === 'satellite' ? google.maps.MapTypeId.HYBRID : google.maps.MapTypeId.ROADMAP,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        zoomControl: true,
        gestureHandling: 'greedy'
      });

      // Native draggable Google Maps marker
      googleMarker = new google.maps.Marker({
        position: { lat: initLat, lng: initLng },
        map: googleMap,
        draggable: true,
        animation: google.maps.Animation.DROP,
        title: "Your Delivery Location"
      });

      // 5km zone circle if store coordinates exist
      if (storeLat !== 0 && storeLng !== 0) {
        googleCircle = new google.maps.Circle({
          strokeColor: '#0C831F',
          strokeOpacity: 0.8,
          strokeWeight: 2,
          fillColor: '#10b981',
          fillOpacity: 0.12,
          map: googleMap,
          center: { lat: storeLat, lng: storeLng },
          radius: maxRadiusKm * 1000
        });

        // Store Hub marker
        new google.maps.Marker({
          position: { lat: storeLat, lng: storeLng },
          map: googleMap,
          icon: {
            url: 'https://maps.google.com/mapfiles/ms/icons/green-dot.png',
            scaledSize: new google.maps.Size(32, 32)
          },
          title: "🏪 Store Hub"
        });
      }

      // Drag listeners on Google Marker
      googleMarker.addListener('drag', function () {
        const pos = googleMarker.getPosition();
        const lat = pos.lat();
        const lng = pos.lng();
        currentMapCoords = { lat, lng };
        updateMapDistanceBadge(lat, lng);
      });

      googleMarker.addListener('dragend', function () {
        const pos = googleMarker.getPosition();
        const lat = pos.lat();
        const lng = pos.lng();
        currentMapCoords = { lat, lng };
        const check = updateMapDistanceBadge(lat, lng);
        reverseGeocode(lat, lng);
        if (check.isWithin) {
          showNotificationToast(`📍 Exact pin location locked (${check.distanceKm} km from store) ✓`);
        }
      });

      googleMap.addListener('click', function (e) {
        const lat = e.latLng.lat();
        const lng = e.latLng.lng();
        googleMarker.setPosition({ lat, lng });
        currentMapCoords = { lat, lng };
        const check = updateMapDistanceBadge(lat, lng);
        reverseGeocode(lat, lng);
        if (check.isWithin) {
          showNotificationToast(`📍 Pin placed at location (${check.distanceKm} km) ✓`);
        }
      });

      // Attach native Google Places Autocomplete if available
      const searchInput = document.getElementById('map-search-input');
      if (searchInput && window.google.maps.places && window.google.maps.places.Autocomplete) {
        try {
          if (!googleAutocomplete) {
            googleAutocomplete = new google.maps.places.Autocomplete(searchInput, {
              componentRestrictions: { country: 'in' },
              fields: ['geometry', 'name', 'formatted_address', 'address_components']
            });
            if (storeLat !== 0 && storeLng !== 0) {
              const bounds = new google.maps.LatLngBounds(
                new google.maps.LatLng(storeLat - 0.08, storeLng - 0.08),
                new google.maps.LatLng(storeLat + 0.08, storeLng + 0.08)
              );
              googleAutocomplete.setBounds(bounds);
            }
            googleAutocomplete.addListener('place_changed', function () {
              const place = googleAutocomplete.getPlace();
              if (place && place.geometry && place.geometry.location) {
                const plat = place.geometry.location.lat();
                const plng = place.geometry.location.lng();
                panMapTo(plat, plng, 17);
                setMarkerPosition(plat, plng);
                reverseGeocode(plat, plng);
                showNotificationToast(`📍 Guided to ${place.name || 'location'}! Drag pin to fine-tune.`);
              }
            });
          }
        } catch (e) {
          console.warn("Google Places Autocomplete init warning:", e);
        }
      }

      isNativeGoogleMap = true;
      updateMapDistanceBadge(initLat, initLng);
      return;
    } catch (e) {
      console.warn("Native Google Maps initialization error, falling back to Leaflet:", e);
    }
  }

  // FALLBACK: Leaflet Map with Google Roadmap & Satellite Tile Layers
  isNativeGoogleMap = false;
  if (typeof L === 'undefined') {
    container.innerHTML = `
      <div class="h-full flex flex-col items-center justify-center p-4 text-center space-y-2 bg-gray-50 text-gray-500">
        <span class="text-3xl">🗺️</span>
        <p class="font-bold text-xs text-gray-800">Map loading...</p>
        <p class="text-[11px]">If offline, you can use the GPS button or enter your address details below.</p>
      </div>
    `;
    return;
  }

  try {
    if (deliveryMap) {
      deliveryMap.remove();
      deliveryMap = null;
    }

    deliveryMap = L.map('delivery-map-picker', {
      zoomControl: true,
      attributionControl: false
    }).setView([initLat, initLng], 15);

    // Google Maps Tile Layers (High-resolution Google Roadmap & Satellite Imagery)
    googleRoadmapLayer = L.tileLayer('https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: 'Map data © Google'
    });

    googleSatelliteLayer = L.tileLayer('https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      maxZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
      attribution: 'Imagery © Google'
    });

    if (currentMapTileType === 'satellite') {
      googleSatelliteLayer.addTo(deliveryMap);
    } else {
      googleRoadmapLayer.addTo(deliveryMap);
    }

    // Draw store hub & 5km circle if store coordinates exist
    if (storeLat !== 0 && storeLng !== 0) {
      const storeIcon = L.divIcon({
        className: 'store-map-icon',
        html: '<div style="background:#0C831F;color:white;padding:3px 8px;border-radius:10px;font-weight:900;font-size:10px;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;display:flex;align-items:center;gap:3px;border:1.5px solid white;">🏪 Store Hub</div>',
        iconSize: [80, 22],
        iconAnchor: [40, 11]
      });
      L.marker([storeLat, storeLng], { icon: storeIcon, interactive: false }).addTo(deliveryMap);

      deliveryCircle = L.circle([storeLat, storeLng], {
        radius: maxRadiusKm * 1000,
        color: '#0C831F',
        fillColor: '#10b981',
        fillOpacity: 0.12,
        weight: 2,
        dashArray: '5, 5'
      }).addTo(deliveryMap);
    }

    // Draggable customer pin
    const pinIcon = L.divIcon({
      className: 'customer-pin-icon',
      html: '<div style="font-size:32px;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.45));cursor:grab;line-height:1;">📍</div>',
      iconSize: [32, 32],
      iconAnchor: [16, 32]
    });

    deliveryMarker = L.marker([initLat, initLng], {
      draggable: true,
      icon: pinIcon
    }).addTo(deliveryMap);

    currentMapCoords = { lat: initLat, lng: initLng };
    updateMapDistanceBadge(initLat, initLng);

    deliveryMarker.on('drag', function (e) {
      const pos = e.target.getLatLng();
      currentMapCoords = { lat: pos.lat, lng: pos.lng };
      updateMapDistanceBadge(pos.lat, pos.lng);
    });

    deliveryMarker.on('dragend', function (e) {
      const pos = e.target.getLatLng();
      currentMapCoords = { lat: pos.lat, lng: pos.lng };
      const check = updateMapDistanceBadge(pos.lat, pos.lng);
      reverseGeocode(pos.lat, pos.lng);
      if (check.isWithin) {
        showNotificationToast(`📍 Exact pin location locked (${check.distanceKm} km from store) ✓`);
      }
    });

    deliveryMap.on('click', function (e) {
      deliveryMarker.setLatLng(e.latlng);
      currentMapCoords = { lat: e.latlng.lat, lng: e.latlng.lng };
      const check = updateMapDistanceBadge(e.latlng.lat, e.latlng.lng);
      reverseGeocode(e.latlng.lat, e.latlng.lng);
      if (check.isWithin) {
        showNotificationToast(`📍 Pin placed at location (${check.distanceKm} km) ✓`);
      }
    });

    setTimeout(() => {
      if (deliveryMap) deliveryMap.invalidateSize();
    }, 250);
  } catch (err) {
    console.warn("Leaflet map initialization error:", err);
  }
}

// ================= COMPREHENSIVE 200+ PUNE SOCIETIES & LANDMARKS DIRECTORY =================
// Pre-indexed for 0ms Instant Match across Kondhwa, NIBM, Wanowrie, Salunke Vihar, Undri, Mohammadwadi, Bibwewadi, Katraj, Camp, Hadapsar, Market Yard
const LOCAL_PUNE_SOCIETIES = [
  // Kondhwa / NIBM Road
  { name: "Kumar Palmcrest", area: "Kondhwa", road: "Kondhwa Main Road", pincode: "411048", lat: 18.4721, lng: 73.8864 },
  { name: "Kumar Sublime", area: "Kondhwa", road: "Kondhwa Budruk", pincode: "411048", lat: 18.4682, lng: 73.8841 },
  { name: "Kumar Park West", area: "Kondhwa", road: "Kondhwa Main Road", pincode: "411048", lat: 18.4715, lng: 73.8870 },
  { name: "Kumar Surabhi", area: "Pune-Satara Road", road: "Parvati", pincode: "411009", lat: 18.4891, lng: 73.8562 },
  { name: "Kumar Prithvi", area: "Market Yard", road: "Salisbury Park", pincode: "411037", lat: 18.4905, lng: 73.8712 },
  { name: "Kumar Pebble Park", area: "Hadapsar", road: "Handewadi Road", pincode: "411028", lat: 18.4851, lng: 73.9312 },
  { name: "Kumar Paras", area: "Salisbury Park", road: "Salisbury Park", pincode: "411037", lat: 18.4955, lng: 73.8735 },
  { name: "Kumar Park Residency", area: "Salisbury Park", road: "Salisbury Park", pincode: "411037", lat: 18.4970, lng: 73.8750 },
  { name: "Kumar Picasso", area: "Hadapsar", road: "Handewadi Road", pincode: "411028", lat: 18.4980, lng: 73.9350 },
  { name: "Kumar Primavera", area: "Wadgaon Sheri", road: "Kalyani Nagar Road", pincode: "411014", lat: 18.5430, lng: 73.9210 },
  { name: "Bramha Avenue", area: "Kondhwa", road: "Jyoti Chowk", pincode: "411048", lat: 18.4789, lng: 73.8885 },
  { name: "Bramha Emerald County", area: "Kondhwa", road: "NIBM Road", pincode: "411048", lat: 18.4764, lng: 73.8912 },
  { name: "Bramha Horizon", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4755, lng: 73.8895 },
  { name: "Bramha Memories", area: "Kondhwa", road: "NIBM Road", pincode: "411048", lat: 18.4770, lng: 73.8920 },
  { name: "Bramha Majestic", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4755, lng: 73.8920 },
  { name: "Bramha Angan", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4842, lng: 73.8955 },
  { name: "Bramha Sun City", area: "Kalyani Nagar / Wadgaon Sheri", road: "New Kalyani Nagar", pincode: "411014", lat: 18.5478, lng: 73.9065 },
  { name: "Clover Highlands", area: "NIBM Road", road: "NIBM Road", pincode: "411048", lat: 18.4735, lng: 73.8972 },
  { name: "Clover Palisades", area: "NIBM Undri Road", road: "Undri Road", pincode: "411048", lat: 18.4668, lng: 73.9012 },
  { name: "Clover Hills", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4771, lng: 73.8945 },
  { name: "Clover Citadel", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4860, lng: 73.8950 },
  { name: "Clover Park View", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4741, lng: 73.9082 },
  { name: "Clover Village", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4840, lng: 73.8945 },
  { name: "Clover Acropolis", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4855, lng: 73.8970 },
  { name: "Clover Metropolis", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4765, lng: 73.8890 },
  { name: "Dorabjee Heritage Mall", area: "NIBM", road: "NIBM Undri Road", pincode: "411048", lat: 18.4691, lng: 73.8985 },
  { name: "Dorabjee Paradise", area: "Mohammadwadi", road: "Corinthians Club Road", pincode: "411060", lat: 18.4688, lng: 73.9056 },
  { name: "Dorabjee Enclave", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4865, lng: 73.8940 },
  { name: "Sunshree Emerald", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4782, lng: 73.8931 },
  { name: "Sunshree Woods", area: "NIBM", road: "Salunke Vihar Road", pincode: "411048", lat: 18.4795, lng: 73.8942 },
  { name: "Sunshree Kangan", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4778, lng: 73.8925 },
  { name: "Sunshree Gold", area: "NIBM", road: "Salunke Vihar Road", pincode: "411048", lat: 18.4802, lng: 73.8938 },
  { name: "Sunshree Classic", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4788, lng: 73.8929 },
  { name: "Sunshree Flower Valley", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4820, lng: 73.8935 },
  { name: "Mayfair Elegance", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4745, lng: 73.8965 },
  { name: "Mayfair Eleganza", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4750, lng: 73.8958 },
  { name: "Hill Mist Garden", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4715, lng: 73.8941 },
  { name: "Hill Mist Harmony", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4725, lng: 73.8950 },
  { name: "Cloud 9", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4758, lng: 73.8981 },
  { name: "Palace Orchard", area: "NIBM", road: "Undri Road", pincode: "411048", lat: 18.4695, lng: 73.8971 },
  { name: "Bizzbay Mall", area: "NIBM", road: "NIBM Undri Road", pincode: "411048", lat: 18.4685, lng: 73.8992 },
  { name: "Kausar Baugh", area: "Kondhwa", road: "Kausar Baugh Road", pincode: "411048", lat: 18.4761, lng: 73.8892 },
  { name: "Meeta Nagar", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4731, lng: 73.8845 },
  { name: "Mithanagar", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4755, lng: 73.8832 },
  { name: "Konark Pooram", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4782, lng: 73.8889 },
  { name: "Konark Indrayu", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4768, lng: 73.8878 },
  { name: "Konark Bella Vista", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4760, lng: 73.8935 },
  { name: "Kubera Park", area: "Kondhwa", road: "Lullanagar", pincode: "411040", lat: 18.4895, lng: 73.8872 },
  { name: "Kubera Garden", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4740, lng: 73.8860 },
  { name: "Fakhri Hills", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4710, lng: 73.8830 },
  { name: "B M K Towers", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4745, lng: 73.8840 },
  { name: "Silver Crest", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4720, lng: 73.8850 },
  { name: "Green Park", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4730, lng: 73.8870 },
  { name: "Ashoka Mews", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4750, lng: 73.8880 },
  { name: "Jyoti Chowk", area: "Kondhwa", road: "Kondhwa Main Road", pincode: "411048", lat: 18.4785, lng: 73.8880 },
  { name: "Kondhwa Police Station", area: "Kondhwa", road: "Kondhwa Main Road", pincode: "411048", lat: 18.4725, lng: 73.8860 },
  { name: "Sheetla Devi Temple", area: "Kondhwa", road: "Kondhwa Khurd", pincode: "411048", lat: 18.4745, lng: 73.8850 },
  { name: "Prime Multispeciality Hospital", area: "Kondhwa", road: "Kondhwa Main Road", pincode: "411048", lat: 18.4735, lng: 73.8875 },
  { name: "Satyanand Hospital", area: "Kondhwa", road: "Kondhwa", pincode: "411048", lat: 18.4710, lng: 73.8855 },
  { name: "Khadi Machine Chowk", area: "Kondhwa", road: "Kondhwa Budruk", pincode: "411048", lat: 18.4625, lng: 73.8860 },
  { name: "Tilekar Nagar", area: "Kondhwa", road: "Kondhwa Budruk", pincode: "411048", lat: 18.4590, lng: 73.8840 },
  { name: "Sinhgad City School", area: "Kondhwa", road: "Kondhwa Budruk", pincode: "411048", lat: 18.4635, lng: 73.8855 },
  { name: "NIBM Campus", area: "NIBM", road: "NIBM Road", pincode: "411048", lat: 18.4765, lng: 73.8970 },

  // Wanowrie & Salunke Vihar
  { name: "Salunke Vihar", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4831, lng: 73.8951 },
  { name: "Salunke Vihar Society Gate 1", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4830, lng: 73.8945 },
  { name: "Salunke Vihar Society Gate 2", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4835, lng: 73.8958 },
  { name: "ABC Farms", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4815, lng: 73.8960 },
  { name: "Oxford Village", area: "Wanowrie", road: "Kedari Nagar", pincode: "411040", lat: 18.4875, lng: 73.8979 },
  { name: "Oxford Comforts", area: "Wanowrie", road: "Kedari Nagar", pincode: "411040", lat: 18.4880, lng: 73.8965 },
  { name: "Oxford Hallmark", area: "Wanowrie", road: "Kedari Nagar", pincode: "411040", lat: 18.4885, lng: 73.8975 },
  { name: "Oxford Blues", area: "Wanowrie", road: "Kedari Nagar", pincode: "411040", lat: 18.4890, lng: 73.8980 },
  { name: "Sacred Heart Town", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4902, lng: 73.8935 },
  { name: "Sacred Heart Mega City", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4910, lng: 73.8945 },
  { name: "Ganga Satellite", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4883, lng: 73.8967 },
  { name: "Green Valley", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4845, lng: 73.8912 },
  { name: "Archana Paradise", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4852, lng: 73.8961 },
  { name: "Kedari Nagar", area: "Wanowrie", road: "Kedari Road", pincode: "411040", lat: 18.4862, lng: 73.8981 },
  { name: "Kedari Heights", area: "Wanowrie", road: "Kedari Nagar", pincode: "411040", lat: 18.4870, lng: 73.8985 },
  { name: "Kedari Landmark", area: "Wanowrie", road: "Kedari Nagar", pincode: "411040", lat: 18.4865, lng: 73.8975 },
  { name: "Lullanagar", area: "Wanowrie", road: "Lullanagar Chowk", pincode: "411040", lat: 18.4912, lng: 73.8856 },
  { name: "Mount Vert Biarritz", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4828, lng: 73.8948 },
  { name: "Raheja Gardens", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4918, lng: 73.8940 },
  { name: "Manish Garden", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4870, lng: 73.8920 },
  { name: "Parmar Nagar", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.5005, lng: 73.9010 },
  { name: "Parmar Park", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4868, lng: 73.8955 },
  { name: "Parmar Galaxy", area: "Fatima Nagar", road: "Fatima Nagar", pincode: "411013", lat: 18.5015, lng: 73.9020 },
  { name: "Fatima Nagar", area: "Wanowrie", road: "Solapur Road", pincode: "411013", lat: 18.5025, lng: 73.9015 },
  { name: "Inamdar Hospital", area: "Fatima Nagar", road: "Fatima Nagar", pincode: "411013", lat: 18.5030, lng: 73.9022 },
  { name: "Command Hospital", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4985, lng: 73.8910 },
  { name: "Ruby Hall Clinic Wanowrie", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4890, lng: 73.8970 },
  { name: "AFMC", area: "Wanowrie", road: "Solapur Road", pincode: "411040", lat: 18.5020, lng: 73.8860 },
  { name: "Sobha Garnet", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4835, lng: 73.8965 },
  { name: "Supreme Palms", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4825, lng: 73.8950 },
  { name: "Supreme Headway", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4850, lng: 73.8930 },
  { name: "Gulmohar Habitat", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4880, lng: 73.8930 },
  { name: "Gulmohar Queenstown", area: "Wanowrie", road: "Salunke Vihar Road", pincode: "411040", lat: 18.4840, lng: 73.8960 },
  { name: "Gulmohar Centre Point", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4875, lng: 73.8940 },
  { name: "Hutchings High School", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4875, lng: 73.8910 },
  { name: "St. Matthew's Academy", area: "Wanowrie", road: "Wanowrie", pincode: "411040", lat: 18.4860, lng: 73.8905 },

  // Mohammadwadi / NIBM Annexe
  { name: "Corinthians Club", area: "Mohammadwadi", road: "Corinthians Club Road", pincode: "411060", lat: 18.4680, lng: 73.9070 },
  { name: "Dorabjee Paradise", area: "Mohammadwadi", road: "Corinthians Club Road", pincode: "411060", lat: 18.4688, lng: 73.9056 },
  { name: "Nyati Estate", area: "Mohammadwadi", road: "Corinthians Club Road", pincode: "411060", lat: 18.4674, lng: 73.9085 },
  { name: "Nyati Enclave", area: "Mohammadwadi", road: "Corinthians Club Road", pincode: "411060", lat: 18.4659, lng: 73.9092 },
  { name: "Nyati County", area: "Mohammadwadi", road: "Corinthians Club Road", pincode: "411060", lat: 18.4665, lng: 73.9078 },
  { name: "Nyati Serenity", area: "Mohammadwadi", road: "Mohammadwadi", pincode: "411060", lat: 18.4698, lng: 73.9112 },
  { name: "Nyati Meadows", area: "Mohammadwadi", road: "Mohammadwadi", pincode: "411060", lat: 18.4710, lng: 73.9125 },
  { name: "Nyati Highlands", area: "Mohammadwadi", road: "Mohammadwadi", pincode: "411060", lat: 18.4660, lng: 73.9065 },
  { name: "Raheja Vistas", area: "NIBM Road", road: "Post Office Road", pincode: "411048", lat: 18.4718, lng: 73.8962 },
  { name: "Raheja Vistas Premiere", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4729, lng: 73.9068 },
  { name: "Raheja Vistas Phase 3", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4735, lng: 73.9070 },
  { name: "Ganga Kingston", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4752, lng: 73.9101 },
  { name: "Ganga Kingston Phase 2", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4755, lng: 73.9105 },
  { name: "Ganga Florentina", area: "NIBM", road: "NIBM Undri Road", pincode: "411048", lat: 18.4705, lng: 73.8998 },
  { name: "Marvel Isola", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4711, lng: 73.9075 },
  { name: "Marvel Ganga Sangria", area: "NIBM Undri Road", road: "Mohammadwadi", pincode: "411060", lat: 18.4645, lng: 73.9051 },
  { name: "Marvel Albesia", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4695, lng: 73.9095 },
  { name: "Marvel Simrose", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4705, lng: 73.9110 },
  { name: "Archana Greens", area: "Mohammadwadi", road: "Mohammadwadi", pincode: "411060", lat: 18.4715, lng: 73.9090 },
  { name: "Elina Living", area: "Mohammadwadi", road: "Mohammadwadi", pincode: "411060", lat: 18.4678, lng: 73.9100 },
  { name: "Kolte Patil Margosa Heights", area: "Mohammadwadi", road: "NIBM Annexe", pincode: "411060", lat: 18.4725, lng: 73.9140 },
  { name: "Sobha Carnation", area: "NIBM Undri Road", road: "NIBM Undri Road", pincode: "411048", lat: 18.4680, lng: 73.9002 },
  { name: "Sobha Ivory", area: "NIBM Undri Road", road: "NIBM Undri Road", pincode: "411048", lat: 18.4675, lng: 73.8995 },
  { name: "Vibgyor High School", area: "NIBM Annexe", road: "Dorabjee Paradise Road", pincode: "411060", lat: 18.4735, lng: 73.9080 },
  { name: "Delhi Public School", area: "Mohammadwadi", road: "DPS Road", pincode: "411060", lat: 18.4640, lng: 73.9135 },

  // Undri & Handewadi
  { name: "The Bishop's Co-Ed School", area: "Undri", road: "Undri Road", pincode: "411060", lat: 18.4575, lng: 73.9130 },
  { name: "Undri Chowk", area: "Undri", road: "Undri Main Road", pincode: "411060", lat: 18.4561, lng: 73.9118 },
  { name: "Nyati Windchimes", area: "Undri", road: "Undri Chowk", pincode: "411060", lat: 18.4589, lng: 73.9142 },
  { name: "Nyati Esteban", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4570, lng: 73.9135 },
  { name: "Dynamic Grandeur", area: "Undri", road: "Undri Chowk", pincode: "411060", lat: 18.4542, lng: 73.9165 },
  { name: "Dynamic Crest", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4550, lng: 73.9170 },
  { name: "Dynamic Oasis", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4535, lng: 73.9160 },
  { name: "Godrej Horizon", area: "Undri", road: "Undri Road", pincode: "411060", lat: 18.4525, lng: 73.9178 },
  { name: "Godrej Greens", area: "Undri", road: "Undri Road", pincode: "411060", lat: 18.4510, lng: 73.9192 },
  { name: "Amit Colori", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4538, lng: 73.9145 },
  { name: "Atur Park", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4580, lng: 73.9105 },
  { name: "Kingston Memories", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4550, lng: 73.9135 },
  { name: "Mantra Essence", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4568, lng: 73.9150 },
  { name: "38 Park Majestique", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4530, lng: 73.9120 },
  { name: "VTP Urban Nest", area: "Undri / Mohammadwadi", road: "Undri Road", pincode: "411060", lat: 18.4625, lng: 73.9110 },
  { name: "Ganga Glitz", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4535, lng: 73.9160 },
  { name: "ARV Regalia", area: "Undri", road: "Undri", pincode: "411060", lat: 18.4555, lng: 73.9140 },
  { name: "ARV New Town", area: "Pisoli / Undri", road: "Pisoli Road", pincode: "411060", lat: 18.4495, lng: 73.9080 },
  { name: "Runwal Seagull", area: "Handewadi", road: "Handewadi Road", pincode: "411028", lat: 18.4762, lng: 73.9315 },
  { name: "Majestique City", area: "Handewadi", road: "Handewadi Road", pincode: "411028", lat: 18.4750, lng: 73.9340 },
  { name: "Silver Stone", area: "Handewadi", road: "Handewadi Road", pincode: "411028", lat: 18.4780, lng: 73.9325 },
  { name: "Dream Infiniti", area: "Handewadi", road: "Handewadi Road", pincode: "411028", lat: 18.4740, lng: 73.9350 },
  { name: "Pisoli", area: "Pisoli", road: "Pisoli Road", pincode: "411060", lat: 18.4480, lng: 73.9050 },
  { name: "Yewalewadi", area: "Yewalewadi", road: "Kondhwa Saswad Road", pincode: "411048", lat: 18.4450, lng: 73.8920 },

  // Market Yard, Gultekdi, Salisbury Park & Bibwewadi
  { name: "Market Yard", area: "Gultekdi", road: "Market Yard Road", pincode: "411037", lat: 18.4885, lng: 73.8682 },
  { name: "Ganga Dham", area: "Market Yard", road: "Market Yard", pincode: "411037", lat: 18.4875, lng: 73.8710 },
  { name: "Ganga Dham Commercial", area: "Market Yard", road: "Market Yard", pincode: "411037", lat: 18.4880, lng: 73.8715 },
  { name: "Ganga Ishanya", area: "Pune-Satara Road", road: "Pune-Satara Road", pincode: "411037", lat: 18.4860, lng: 73.8590 },
  { name: "Salisbury Park", area: "Salisbury Park", road: "Salisbury Park Road", pincode: "411037", lat: 18.4960, lng: 73.8745 },
  { name: "Bibwewadi", area: "Bibwewadi", road: "Bibwewadi Road", pincode: "411037", lat: 18.4735, lng: 73.8612 },
  { name: "Upper Indira Nagar", area: "Bibwewadi", road: "Bibwewadi", pincode: "411037", lat: 18.4682, lng: 73.8645 },
  { name: "Lower Indira Nagar", area: "Bibwewadi", road: "Bibwewadi", pincode: "411037", lat: 18.4710, lng: 73.8630 },
  { name: "Chintamani Nagar", area: "Bibwewadi", road: "Bibwewadi", pincode: "411037", lat: 18.4760, lng: 73.8625 },
  { name: "Vardhaman Heights", area: "Bibwewadi", road: "Bibwewadi", pincode: "411037", lat: 18.4720, lng: 73.8620 },
  { name: "Pancharatna Society", area: "Bibwewadi", road: "Bibwewadi", pincode: "411037", lat: 18.4740, lng: 73.8635 },
  { name: "Lake Town", area: "Bibwewadi", road: "Katraj Bibwewadi Road", pincode: "411037", lat: 18.4650, lng: 73.8610 },
  { name: "Adinath Society", area: "Pune-Satara Road", road: "Pune-Satara Road", pincode: "411037", lat: 18.4850, lng: 73.8575 },
  { name: "Walvekar Nagar", area: "Parvati", road: "Pune-Satara Road", pincode: "411009", lat: 18.4910, lng: 73.8550 },
  { name: "Dhankawadi", area: "Dhankawadi", road: "Dhankawadi Chowk", pincode: "411043", lat: 18.4660, lng: 73.8540 },

  // Katraj & Katraj-Kondhwa Road
  { name: "Katraj Chowk", area: "Katraj", road: "Katraj Chowk", pincode: "411046", lat: 18.4552, lng: 73.8582 },
  { name: "Katraj Snake Park", area: "Katraj", road: "Satara Road", pincode: "411046", lat: 18.4530, lng: 73.8615 },
  { name: "Katraj Kondhwa Road", area: "Katraj / Kondhwa", road: "Katraj Kondhwa Road", pincode: "411046", lat: 18.4582, lng: 73.8715 },
  { name: "Gokul Nagar", area: "Kondhwa", road: "Katraj Kondhwa Road", pincode: "411048", lat: 18.4610, lng: 73.8760 },
  { name: "Gokul Nagar Bus Stop", area: "Kondhwa", road: "Katraj Kondhwa Road", pincode: "411048", lat: 18.4605, lng: 73.8755 },
  { name: "ISKCON NVCC Temple", area: "Kondhwa / Katraj", road: "Katraj Kondhwa Road", pincode: "411048", lat: 18.4585, lng: 73.8825 },
  { name: "Shatrunjay Temple", area: "Kondhwa", road: "Katraj Kondhwa Road", pincode: "411048", lat: 18.4600, lng: 73.8740 },
  { name: "Kolte Patil Three Jewels", area: "Kondhwa", road: "Katraj Kondhwa Road", pincode: "411048", lat: 18.4565, lng: 73.8815 },
  { name: "Bharti Vidyapeeth", area: "Katraj", road: "Pune-Satara Road", pincode: "411046", lat: 18.4590, lng: 73.8530 },
  { name: "PICT College", area: "Katraj", road: "Katraj-Dehu Road Bypass", pincode: "411046", lat: 18.4570, lng: 73.8510 },
  { name: "Wonder City", area: "Katraj", road: "Katraj", pincode: "411046", lat: 18.4540, lng: 73.8560 },
  { name: "Sukhsagar Nagar", area: "Katraj", road: "Katraj", pincode: "411046", lat: 18.4620, lng: 73.8680 },
  { name: "Rajas Society", area: "Katraj", road: "Katraj", pincode: "411046", lat: 18.4575, lng: 73.8640 },

  // Hadapsar, Magarpatta & Amanora
  { name: "Magarpatta City", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5132, lng: 73.9272 },
  { name: "Magarpatta Cosmos", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5140, lng: 73.9280 },
  { name: "Magarpatta Roystonea", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5120, lng: 73.9260 },
  { name: "Magarpatta Jasminium", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5115, lng: 73.9250 },
  { name: "Magarpatta Laburnum", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5150, lng: 73.9290 },
  { name: "Amanora Park Town", area: "Hadapsar", road: "Amanora Park Town", pincode: "411028", lat: 18.5185, lng: 73.9352 },
  { name: "Amanora Future Towers", area: "Hadapsar", road: "Amanora Park Town", pincode: "411028", lat: 18.5175, lng: 73.9345 },
  { name: "Amanora Gateway Towers", area: "Hadapsar", road: "Amanora Park Town", pincode: "411028", lat: 18.5190, lng: 73.9360 },
  { name: "Season's Mall", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5180, lng: 73.9325 },
  { name: "Marvel Bounty", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5085, lng: 73.9295 },
  { name: "Nobel Hospital", area: "Hadapsar", road: "Magarpatta Road", pincode: "411028", lat: 18.5040, lng: 73.9300 },
  { name: "Hadapsar Gadital", area: "Hadapsar", road: "Solapur Road", pincode: "411028", lat: 18.5010, lng: 73.9320 },
  { name: "Vaiduwadi", area: "Hadapsar", road: "Hadapsar", pincode: "411013", lat: 18.5050, lng: 73.9180 },
  { name: "Ramtekdi", area: "Hadapsar", road: "Hadapsar Industrial Estate", pincode: "411013", lat: 18.5015, lng: 73.9120 },

  // Camp, Swargate & Central Pune
  { name: "Camp MG Road", area: "Camp", road: "MG Road", pincode: "411001", lat: 18.5172, lng: 73.8785 },
  { name: "East Street", area: "Camp", road: "East Street", pincode: "411001", lat: 18.5160, lng: 73.8810 },
  { name: "Aurora Towers", area: "Camp", road: "Moledina Road", pincode: "411001", lat: 18.5180, lng: 73.8770 },
  { name: "SGS Mall", area: "Camp", road: "Moledina Road", pincode: "411001", lat: 18.5155, lng: 73.8795 },
  { name: "Poona Club", area: "Camp", road: "Bund Garden Road", pincode: "411001", lat: 18.5230, lng: 73.8820 },
  { name: "Turf Club", area: "Camp", road: "Race Course Road", pincode: "411001", lat: 18.5080, lng: 73.8840 },
  { name: "Swargate", area: "Swargate", road: "Swargate Chowk", pincode: "411042", lat: 18.5010, lng: 73.8580 },
  { name: "Seven Loves Chowk", area: "Gultekdi", road: "Shankarsheth Road", pincode: "411042", lat: 18.5020, lng: 73.8660 },
  { name: "Timber Market", area: "Bhavani Peth", road: "Timber Market Road", pincode: "411042", lat: 18.5045, lng: 73.8700 },
  { name: "Pune Railway Station", area: "Pune Station", road: "Station Road", pincode: "411001", lat: 18.5285, lng: 73.8745 }
];

// Stopwords set for Indian residential address search
const PUNE_STOP_WORDS = new Set([
  'flat', 'flt', 'bldg', 'building', 'wing', 'room', 'rm', 'house', 'hs', 'apt', 'apartment',
  'floor', 'fl', 'opp', 'opposite', 'near', 'nr', 'behind', 'bh', 'beside', 'next', 'road',
  'rd', 'lane', 'ln', 'chowk', 'chwk', 'pune', 'maharashtra', 'mh', 'india', 'society', 'soc',
  'nagar', 'colony', 'park', 'vihar', 'city', 'heights', 'residency', 'enclave', 'phase',
  'block', 'sector', 'gate', 'no', 'num', 'number', 'floor', 'first', 'second', 'third'
]);

// General Pune locality center coordinates for guaranteed fallback guidance (Pin never stays static)
const PUNE_GENERAL_AREAS = [
  { name: "Kondhwa", lat: 18.4721, lng: 73.8864, road: "Kondhwa Main Road", pincode: "411048" },
  { name: "NIBM Road", lat: 18.4748, lng: 73.8955, road: "NIBM Road", pincode: "411048" },
  { name: "Wanowrie", lat: 18.4872, lng: 73.8945, road: "Wanowrie Bazar", pincode: "411040" },
  { name: "Salunke Vihar", lat: 18.4831, lng: 73.8951, road: "Salunke Vihar Road", pincode: "411040" },
  { name: "Undri", lat: 18.4561, lng: 73.9118, road: "Undri Chowk", pincode: "411060" },
  { name: "Mohammadwadi", lat: 18.4715, lng: 73.9082, road: "Corinthians Road", pincode: "411060" },
  { name: "Bibwewadi", lat: 18.4735, lng: 73.8612, road: "Bibwewadi Road", pincode: "411037" },
  { name: "Katraj", lat: 18.4552, lng: 73.8582, road: "Katraj Chowk", pincode: "411046" },
  { name: "Market Yard", lat: 18.4885, lng: 73.8682, road: "Market Yard Road", pincode: "411037" },
  { name: "Salisbury Park", lat: 18.4960, lng: 73.8745, road: "Salisbury Park", pincode: "411037" },
  { name: "Hadapsar", lat: 18.5010, lng: 73.9320, road: "Solapur Road", pincode: "411028" },
  { name: "Camp", lat: 18.5172, lng: 73.8785, road: "MG Road", pincode: "411001" },
  { name: "Fatima Nagar", lat: 18.5025, lng: 73.9015, road: "Fatima Nagar Chowk", pincode: "411013" },
  { name: "Lullanagar", lat: 18.4912, lng: 73.8856, road: "Lullanagar Chowk", pincode: "411040" },
  { name: "Pisoli", lat: 18.4480, lng: 73.9050, road: "Pisoli Road", pincode: "411060" },
  { name: "Handewadi", lat: 18.4762, lng: 73.9315, road: "Handewadi Road", pincode: "411028" },
  { name: "Kalyani Nagar", lat: 18.5478, lng: 73.9065, road: "New Kalyani Nagar", pincode: "411014" },
  { name: "Swargate", lat: 18.5010, lng: 73.8580, road: "Swargate", pincode: "411042" }
];

let addressSearchDebounceTimer = null;
let googleMapsPlacesService = null;
let googleMapsAutocompleteService = null;

// Parse coordinates or Google Maps share links pasted into search input
function tryParseGoogleMapsLinkOrCoords(inputStr) {
  if (!inputStr || typeof inputStr !== 'string') return null;
  const s = inputStr.trim();

  // 1. Plain lat, lng: "18.4721, 73.8864" or "18.4721,73.8864" or "18.4721 73.8864"
  const plainMatch = s.match(/^\s*([+-]?\d{1,2}\.\d+)\s*[, \t]+\s*([+-]?\d{1,3}\.\d+)\s*$/);
  if (plainMatch) {
    return { lat: parseFloat(plainMatch[1]), lng: parseFloat(plainMatch[2]), source: 'Coordinates' };
  }

  // 2. Google Maps URL with @lat,lng: ".../@18.4721,73.8864,17z..."
  const atMatch = s.match(/@([+-]?\d{1,2}\.\d+),([+-]?\d{1,3}\.\d+)/);
  if (atMatch) {
    return { lat: parseFloat(atMatch[1]), lng: parseFloat(atMatch[2]), source: 'Google Maps Link' };
  }

  // 3. Google Maps URL with ?q=lat,lng or &ll=lat,lng
  const qMatch = s.match(/[?&](?:q|ll|query)=([+-]?\d{1,2}\.\d+),([+-]?\d{1,3}\.\d+)/);
  if (qMatch) {
    return { lat: parseFloat(qMatch[1]), lng: parseFloat(qMatch[2]), source: 'Google Maps Link' };
  }

  // 4. Google Maps destination=lat,lng
  const destMatch = s.match(/destination=([+-]?\d{1,2}\.\d+),([+-]?\d{1,3}\.\d+)/);
  if (destMatch) {
    return { lat: parseFloat(destMatch[1]), lng: parseFloat(destMatch[2]), source: 'Google Maps Link' };
  }

  return null;
}

// Open Google Maps search in a new tab so user can pick their exact building and paste link
function openDirectGoogleMapsPicker() {
  const query = (document.getElementById('map-search-input')?.value || '').trim();
  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  const targetLat = currentMapCoords.lat || storeLat;
  const targetLng = currentMapCoords.lng || storeLng;

  let url = '';
  if (query) {
    url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query + ' Pune')}`;
  } else {
    url = `https://www.google.com/maps/@${targetLat},${targetLng},17z`;
  }

  window.open(url, '_blank');
  showNotificationToast("🗺️ In Google Maps: Locate house, tap 'Share' -> 'Copy Link', then paste it here!");
}

// Dynamically load Google Maps Places JavaScript SDK when an API key is configured
function loadGoogleMapsPlacesSDK(apiKey) {
  if (typeof window === 'undefined') return;
  if (window.google && window.google.maps && window.google.maps.places) {
    if (!googleMapsAutocompleteService) {
      try {
        googleMapsAutocompleteService = new google.maps.places.AutocompleteService();
        const dummyNode = document.createElement('div');
        googleMapsPlacesService = new google.maps.places.PlacesService(dummyNode);
      } catch (e) {}
    }
    return;
  }
  const key = apiKey || state.config?.deliveryZone?.googleMapsApiKey || window.googleMapsApiKey;
  if (!key || isGoogleMapsPlacesLoading) return;

  isGoogleMapsPlacesLoading = true;
  const script = document.createElement('script');
  script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&libraries=places&loading=async`;
  script.async = true;
  script.defer = true;
  script.onload = () => {
    isGoogleMapsPlacesLoading = false;
    try {
      if (window.google && window.google.maps && window.google.maps.places) {
        googleMapsAutocompleteService = new google.maps.places.AutocompleteService();
        const dummyNode = document.createElement('div');
        googleMapsPlacesService = new google.maps.places.PlacesService(dummyNode);
        console.log("✓ Google Maps Places SDK loaded for guided address search");
        // Re-initialize active map if currently open
        const container = document.getElementById('delivery-map-picker');
        if (container && container.offsetParent !== null && !isNativeGoogleMap) {
          initDeliveryMap(currentMapCoords.lat, currentMapCoords.lng);
        }
      }
    } catch (e) {
      console.warn("Google Maps Places initialization error:", e);
    }
  };
  script.onerror = () => {
    isGoogleMapsPlacesLoading = false;
    console.warn("Could not load Google Maps Places SDK (verify API key or network)");
  };
  document.head.appendChild(script);
}

// Search pre-indexed societies in Pune store delivery zone (Instant 0ms latency with fuzzy scoring & stopword filtration)
function searchLocalSocieties(query, storeLat, storeLng, maxRadiusKm) {
  const q = (query || '').toLowerCase().trim();
  if (q.length < 2) return [];

  // Clean and filter tokens
  const rawTokens = q.split(/[\s,./\-_+]+/).filter(Boolean);
  const cleanTokens = rawTokens.filter(t => !PUNE_STOP_WORDS.has(t) && !/^\d+$/.test(t));
  const activeTokens = cleanTokens.length > 0 ? cleanTokens : rawTokens;

  const matched = [];
  LOCAL_PUNE_SOCIETIES.forEach(soc => {
    const socNameLower = soc.name.toLowerCase();
    const fullText = `${soc.name} ${soc.area} ${soc.road} ${soc.pincode}`.toLowerCase();

    let score = 0;
    if (socNameLower === q) {
      score += 200;
    } else if (socNameLower.startsWith(q)) {
      score += 100;
    } else if (socNameLower.includes(q)) {
      score += 60;
    }

    let matchCount = 0;
    activeTokens.forEach(t => {
      if (fullText.includes(t)) {
        score += 25;
        matchCount++;
      }
    });

    if (activeTokens.length > 0 && matchCount === activeTokens.length) {
      score += 50;
    }

    if (score < 20) return;

    let dist = 0;
    if (storeLat !== 0 && storeLng !== 0) {
      dist = calculateDistanceKm(storeLat, storeLng, soc.lat, soc.lng);
    }
    const isWithin = dist <= maxRadiusKm;
    if (isWithin) score += 15;

    matched.push({
      primaryName: soc.name,
      secondaryName: `${soc.road}, ${soc.area} • ${soc.pincode}`,
      road: soc.road,
      suburb: soc.area,
      postcode: soc.pincode,
      lat: soc.lat,
      lng: soc.lng,
      dist: dist,
      isWithin: isWithin,
      badge: '⚡ Local Society',
      score: score
    });
  });

  return matched.sort((a, b) => b.score - a.score).slice(0, 6);
}

// Query Photon Geocoder (Fast Elasticsearch geocoder with typo tolerance)
async function fetchPhotonSuggestions(query, storeLat, storeLng, maxRadiusKm) {
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=${storeLat}&lon=${storeLng}&limit=5`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    if (!data || !Array.isArray(data.features)) return [];

    return data.features.map(f => {
      const p = f.properties || {};
      const coords = f.geometry && f.geometry.coordinates;
      if (!coords || coords.length < 2) return null;
      const lon = coords[0];
      const lat = coords[1];

      let dist = 0;
      if (storeLat !== 0 && storeLng !== 0) {
        dist = calculateDistanceKm(storeLat, storeLng, lat, lon);
      }
      const isWithin = dist <= maxRadiusKm;

      const primary = p.name || query;
      const secondary = [p.street, p.district || p.suburb, p.city, p.postcode].filter(Boolean).join(', ');

      return {
        primaryName: primary,
        secondaryName: secondary || p.state || 'Pune',
        road: p.street || p.name || '',
        suburb: p.district || p.suburb || p.city || '',
        postcode: p.postcode || '',
        lat: lat,
        lng: lon,
        dist: dist,
        isWithin: isWithin,
        badge: '📍 Guided Place'
      };
    }).filter(Boolean);
  } catch (e) {
    return [];
  }
}

// Query OpenStreetMap Nominatim Fallback
async function fetchNominatimSuggestions(query, storeLat, storeLng, maxRadiusKm) {
  try {
    const minLon = (storeLng - 0.20).toFixed(4);
    const maxLat = (storeLat + 0.20).toFixed(4);
    const maxLon = (storeLng + 0.20).toFixed(4);
    const minLat = (storeLat - 0.20).toFixed(4);

    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&viewbox=${minLon},${maxLat},${maxLon},${minLat}&bounded=0&limit=5&addressdetails=1`;
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if (!res.ok) return [];
    let data = await res.json();

    if (!Array.isArray(data) || data.length === 0) {
      const city = state.config?.outletAddress?.city || 'Pune';
      const fallbackUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query + ', ' + city)}&limit=5&addressdetails=1`;
      const fallbackRes = await fetch(fallbackUrl, { headers: { 'Accept-Language': 'en' } });
      if (fallbackRes.ok) data = await fallbackRes.json();
    }

    if (!Array.isArray(data)) return [];

    return data.map(item => {
      const lat = parseFloat(item.lat);
      const lon = parseFloat(item.lon);
      let dist = 0;
      if (storeLat !== 0 && storeLng !== 0) {
        dist = calculateDistanceKm(storeLat, storeLng, lat, lon);
      }
      const isWithin = dist <= maxRadiusKm;
      const nameParts = (item.display_name || '').split(',');
      const primaryName = nameParts[0] || query;
      const secondaryName = nameParts.slice(1, 4).join(',').trim();

      const road = item.address?.road || item.address?.pedestrian || item.address?.suburb || primaryName;
      const suburb = item.address?.suburb || item.address?.neighbourhood || item.address?.city_district || '';
      const postcode = item.address?.postcode || '';

      return {
        primaryName,
        secondaryName,
        road,
        suburb,
        postcode,
        lat,
        lng: lon,
        dist,
        isWithin,
        badge: '🗺️ Map Area'
      };
    });
  } catch (e) {
    return [];
  }
}

// Google Places Autocomplete query
function fetchGooglePlacesPredictions(query, storeLat, storeLng) {
  return new Promise((resolve) => {
    if (!googleMapsAutocompleteService || !window.google || !window.google.maps) {
      return resolve([]);
    }
    try {
      const loc = (storeLat !== 0 && storeLng !== 0) ? new google.maps.LatLng(storeLat, storeLng) : undefined;
      googleMapsAutocompleteService.getPlacePredictions({
        input: query,
        location: loc,
        radius: 7000,
        componentRestrictions: { country: 'in' }
      }, (predictions, status) => {
        if (status === google.maps.places.PlacesServiceStatus.OK && Array.isArray(predictions)) {
          resolve(predictions);
        } else {
          resolve([]);
        }
      });
    } catch (e) {
      resolve([]);
    }
  });
}

function resolveGooglePlaceDetails(placeId) {
  return new Promise((resolve) => {
    if (!googleMapsPlacesService || !window.google || !window.google.maps) {
      return resolve(null);
    }
    try {
      googleMapsPlacesService.getDetails({
        placeId: placeId,
        fields: ['geometry', 'name', 'formatted_address', 'address_components']
      }, (place, status) => {
        if (status === google.maps.places.PlacesServiceStatus.OK && place && place.geometry && place.geometry.location) {
          const lat = place.geometry.location.lat();
          const lng = place.geometry.location.lng();
          resolve({ lat, lng, place });
        } else {
          resolve(null);
        }
      });
    } catch (e) {
      resolve(null);
    }
  });
}

function handleAddressSearchInput(query) {
  const suggestionsBox = document.getElementById('map-search-suggestions');
  if (!suggestionsBox) return;

  if (addressSearchDebounceTimer) {
    clearTimeout(addressSearchDebounceTimer);
  }

  const q = (query || '').trim();
  if (q.length < 2) {
    suggestionsBox.innerHTML = '';
    suggestionsBox.classList.add('hidden');
    return;
  }

  // Check if input is a Google Maps link or coordinates
  const parsedCoords = tryParseGoogleMapsLinkOrCoords(q);
  if (parsedCoords) {
    suggestionsBox.innerHTML = `
      <div 
        onclick="selectGuidedAddressSuggestion(${parsedCoords.lat}, ${parsedCoords.lng}, 'Google Maps Location', 'Drop Pin Location', 'Pune', '')"
        class="p-3 hover:bg-blue-50 cursor-pointer flex items-center justify-between gap-2 border-b border-gray-100"
      >
        <div class="flex items-center gap-2.5">
          <span class="text-xl">🗺️</span>
          <div>
            <div class="font-black text-blue-900 text-xs">Lock ${parsedCoords.source}</div>
            <div class="text-[10px] text-gray-500 font-mono">Lat: ${parsedCoords.lat.toFixed(5)}, Lng: ${parsedCoords.lng.toFixed(5)}</div>
          </div>
        </div>
        <span class="text-[10px] font-extrabold bg-blue-100 text-blue-800 px-2.5 py-1 rounded-full">
          Tap to Fly Here ✈️
        </span>
      </div>
    `;
    suggestionsBox.classList.remove('hidden');
    return;
  }

  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  // Attempt to load Google Places SDK if key is in config
  if (cfg.googleMapsApiKey && !googleMapsAutocompleteService) {
    loadGoogleMapsPlacesSDK(cfg.googleMapsApiKey);
  }

  // Tier 1: Instant local society match (0ms latency)
  const localMatches = searchLocalSocieties(q, storeLat, storeLng, maxRadiusKm);
  if (localMatches.length > 0) {
    renderAddressSuggestions(localMatches, suggestionsBox, q);
  } else {
    suggestionsBox.innerHTML = `
      <div class="p-3 text-center text-gray-400 font-medium text-xs flex items-center justify-center gap-2">
        <svg class="animate-spin h-3.5 w-3.5 text-emerald-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
        </svg>
        <span>Searching Google Maps &amp; Pune societies for "${escapeHtml(q)}"...</span>
      </div>
    `;
    suggestionsBox.classList.remove('hidden');
  }

  addressSearchDebounceTimer = setTimeout(async () => {
    try {
      // Parallel Tier 2 & 3 queries: Google Places, Photon, Nominatim
      const [googlePredictions, photonResults, nominatimResults] = await Promise.all([
        fetchGooglePlacesPredictions(q, storeLat, storeLng),
        fetchPhotonSuggestions(q, storeLat, storeLng, maxRadiusKm),
        fetchNominatimSuggestions(q, storeLat, storeLng, maxRadiusKm)
      ]);

      const combined = [...localMatches];
      const seen = new Set(localMatches.map(m => m.primaryName.toLowerCase()));

      // Process Google Places predictions
      if (googlePredictions && googlePredictions.length > 0) {
        googlePredictions.slice(0, 4).forEach(gp => {
          const mainText = gp.structured_formatting?.main_text || gp.description.split(',')[0];
          if (!seen.has(mainText.toLowerCase())) {
            seen.add(mainText.toLowerCase());
            combined.push({
              primaryName: mainText,
              secondaryName: gp.structured_formatting?.secondary_text || gp.description,
              placeId: gp.place_id,
              badge: '🗺️ Google Place',
              isGooglePlace: true,
              isWithin: true
            });
          }
        });
      }

      // Add Photon results
      photonResults.forEach(pr => {
        if (!seen.has(pr.primaryName.toLowerCase())) {
          seen.add(pr.primaryName.toLowerCase());
          combined.push(pr);
        }
      });

      // Add Nominatim results
      nominatimResults.forEach(nr => {
        if (!seen.has(nr.primaryName.toLowerCase())) {
          seen.add(nr.primaryName.toLowerCase());
          combined.push(nr);
        }
      });

      if (combined.length === 0) {
        // Check general area fallback
        const qLower = q.toLowerCase();
        const matchedArea = PUNE_GENERAL_AREAS.find(a => qLower.includes(a.name.toLowerCase()));
        if (matchedArea) {
          suggestionsBox.innerHTML = `
            <div 
              onclick="selectGuidedAddressSuggestion(${matchedArea.lat}, ${matchedArea.lng}, '${matchedArea.name}', '${matchedArea.road}', '${matchedArea.name}', '${matchedArea.pincode}')"
              class="p-3 hover:bg-emerald-50 cursor-pointer flex items-center justify-between gap-2"
            >
              <div class="flex items-center gap-2">
                <span class="text-base">📍</span>
                <div>
                  <div class="font-bold text-xs text-gray-900">${matchedArea.name} Area</div>
                  <div class="text-[10px] text-gray-500">${matchedArea.road}, Pune • ${matchedArea.pincode}</div>
                </div>
              </div>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                Fly to Area ✈️
              </span>
            </div>
          `;
          suggestionsBox.classList.remove('hidden');
          return;
        }

        suggestionsBox.innerHTML = `
          <div class="p-3 text-center text-gray-500 text-xs">
            <span class="block text-gray-700 font-semibold mb-0.5">No exact area found for "${escapeHtml(q)}"</span>
            <div class="flex items-center justify-center gap-2 mt-2">
              <button type="button" onclick="openDirectGoogleMapsPicker()" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg font-bold text-[11px] border border-blue-200">
                🗺️ Open in Google Maps
              </button>
              <button type="button" onclick="searchAndGuideMapPin('${escapeHtml(q)}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg font-bold text-[11px] border border-emerald-200">
                📍 Guide Closest
              </button>
            </div>
          </div>
        `;
        suggestionsBox.classList.remove('hidden');
        return;
      }

      renderAddressSuggestions(combined.slice(0, 7), suggestionsBox, q);
    } catch (err) {
      console.warn("Address search error:", err);
    }
  }, 220);
}

function renderAddressSuggestions(items, suggestionsBox, query) {
  if (!items || items.length === 0) {
    suggestionsBox.classList.add('hidden');
    return;
  }

  suggestionsBox.innerHTML = items.map((item) => {
    const isGoogle = !!item.isGooglePlace;
    const safePrimary = (item.primaryName || query).replace(/'/g, "\\'");
    const safeRoad = (item.road || '').replace(/'/g, "\\'");
    const safeSuburb = (item.suburb || '').replace(/'/g, "\\'");
    const safePostcode = (item.postcode || '').replace(/'/g, "\\'");
    const placeIdArg = item.placeId ? `'${item.placeId}'` : 'null';

    const distLabel = item.dist > 0 ? `${item.dist} km` : (isGoogle ? 'Google Map' : 'In Zone');
    const isWithin = item.isWithin !== false;

    return `
      <div 
        onclick="selectGuidedAddressSuggestion(${item.lat || 0}, ${item.lng || 0}, '${safePrimary}', '${safeRoad}', '${safeSuburb}', '${safePostcode}', ${placeIdArg})"
        class="p-2.5 hover:bg-emerald-50 cursor-pointer flex items-start justify-between gap-2 transition-colors border-b border-gray-100 last:border-b-0"
      >
        <div class="flex items-start gap-2.5 flex-1 min-w-0">
          <span class="text-base flex-shrink-0 mt-0.5">${item.badge?.includes('Local') ? '🏢' : '📍'}</span>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="font-bold text-gray-900 text-xs truncate">${escapeHtml(item.primaryName)}</span>
              ${item.badge ? `<span class="text-[9px] font-bold px-1.5 py-0.2 bg-emerald-50 text-emerald-700 rounded border border-emerald-200">${item.badge}</span>` : ''}
            </div>
            <div class="text-[10px] text-gray-500 truncate mt-0.5">${escapeHtml(item.secondaryName || '')}</div>
          </div>
        </div>
        <div class="flex-shrink-0 text-right">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${isWithin ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">
            ${distLabel}
          </span>
        </div>
      </div>
    `;
  }).join('');

  suggestionsBox.classList.remove('hidden');
}

async function selectGuidedAddressSuggestion(lat, lng, primaryName, road, suburb, postcode, placeId = null) {
  const suggestionsBox = document.getElementById('map-search-suggestions');
  if (suggestionsBox) suggestionsBox.classList.add('hidden');

  let finalLat = parseFloat(lat) || 0;
  let finalLng = parseFloat(lng) || 0;

  // If this was a Google Place without lat/lng yet, resolve coordinates via PlacesService
  if (placeId && (finalLat === 0 || finalLng === 0)) {
    const details = await resolveGooglePlaceDetails(placeId);
    if (details) {
      finalLat = details.lat;
      finalLng = details.lng;
    }
  }

  const searchInput = document.getElementById('map-search-input');
  if (searchInput) searchInput.value = primaryName || '';

  const ad1AreaLabel = document.getElementById('ad1-area-label');
  const ad1AreaSub = document.getElementById('ad1-area-sub');
  const ad1CompleteInput = document.getElementById('ad1-input-complete-address');
  if (ad1AreaLabel) ad1AreaLabel.textContent = primaryName || 'Pune Society';
  if (ad1AreaSub) ad1AreaSub.textContent = [road, suburb].filter(Boolean).join(', ') || 'Pune, Maharashtra';
  if (ad1CompleteInput) {
    const full = [primaryName, road, suburb].filter(Boolean).join(', ');
    if (full) ad1CompleteInput.value = full;
  }

  const streetInput = document.getElementById('map-input-street');
  if (streetInput) {
    const combined = [road, suburb].filter(Boolean).join(', ');
    streetInput.value = combined || primaryName || '';
  }

  const pinInput = document.getElementById('map-input-pincode');
  if (pinInput && postcode && !pinInput.value) {
    pinInput.value = postcode;
  }

  if (finalLat === 0 || finalLng === 0) {
    const cfg = state.config?.deliveryZone || {};
    finalLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
    finalLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  }

  currentMapCoords = { lat: finalLat, lng: finalLng };

  panMapTo(finalLat, finalLng, 17);
  setMarkerPosition(finalLat, finalLng);

  if (!isNativeGoogleMap && deliveryMarker && deliveryMarker.bindPopup) {
    deliveryMarker.bindPopup(`
      <div class="p-1 text-center" style="min-width:180px;">
        <div class="font-black text-xs text-emerald-800">📍 Guided to ${escapeHtml(primaryName)}!</div>
        <div class="text-[11px] text-gray-700 font-semibold mt-1">Now drag this pin to your exact building or gate 👇</div>
      </div>
    `).openPopup();

    setTimeout(() => {
      if (deliveryMarker && deliveryMarker.closePopup) {
        deliveryMarker.closePopup();
      }
    }, 4500);
  }

  updateMapDistanceBadge(finalLat, finalLng);
  showNotificationToast(`📍 Guided to ${primaryName}! Drag pin to your exact building or gate.`);
}

async function searchAndGuideMapPin(query) {
  const rawQ = (query || document.getElementById('map-search-input')?.value || document.getElementById('map-input-street')?.value || '').trim();
  const suggestionsBox = document.getElementById('map-search-suggestions');
  if (suggestionsBox) suggestionsBox.classList.add('hidden');

  if (!rawQ) {
    showNotificationToast("Please type an area or paste a Google Maps link to guide pin.");
    const input = document.getElementById('map-search-input');
    if (input) input.focus();
    return;
  }

  // 1. Check if user entered coordinates or a Google Maps URL!
  const parsedCoords = tryParseGoogleMapsLinkOrCoords(rawQ);
  if (parsedCoords) {
    selectGuidedAddressSuggestion(parsedCoords.lat, parsedCoords.lng, "Google Maps Location", "Drop Pin Location", "Pune", "", null);
    showNotificationToast(`📍 Exact coordinates locked from ${parsedCoords.source}! Within 5km zone ✓`);
    return;
  }

  const btn = document.getElementById('btn-map-search-guide');
  const origText = btn ? btn.innerHTML : "Guide Pin 📍";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span>⏳ Guiding...</span>`;
  }

  try {
    const cfg = state.config?.deliveryZone || {};
    const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
    const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
    const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

    // 2. Check local Pune societies first (instant 0ms)
    const localMatches = searchLocalSocieties(rawQ, storeLat, storeLng, maxRadiusKm);
    if (localMatches.length > 0) {
      const top = localMatches[0];
      selectGuidedAddressSuggestion(top.lat, top.lng, top.primaryName, top.road, top.suburb, top.postcode);
      return;
    }

    // 3. Check Google Places if SDK loaded
    if (googleMapsAutocompleteService) {
      const gResults = await fetchGooglePlacesPredictions(rawQ, storeLat, storeLng);
      if (gResults.length > 0) {
        const topG = gResults[0];
        const mainText = topG.structured_formatting?.main_text || topG.description.split(',')[0];
        const details = await resolveGooglePlaceDetails(topG.place_id);
        if (details) {
          selectGuidedAddressSuggestion(details.lat, details.lng, mainText, mainText, details.place?.formatted_address || '', '');
          return;
        }
      }
    }

    // 4. Check Photon fast geocoder
    const photonResults = await fetchPhotonSuggestions(rawQ, storeLat, storeLng, maxRadiusKm);
    if (photonResults.length > 0) {
      const topP = photonResults[0];
      selectGuidedAddressSuggestion(topP.lat, topP.lng, topP.primaryName, topP.road, topP.suburb, topP.postcode);
      return;
    }

    // 5. Nominatim fallback
    const nominatimResults = await fetchNominatimSuggestions(rawQ, storeLat, storeLng, maxRadiusKm);
    if (nominatimResults.length > 0) {
      const topN = nominatimResults[0];
      selectGuidedAddressSuggestion(topN.lat, topN.lng, topN.primaryName, topN.road, topN.suburb, topN.postcode);
      return;
    }

    // 6. Locality keyword fallback: NEVER leave the pin static!
    const qLower = rawQ.toLowerCase();
    const matchedArea = PUNE_GENERAL_AREAS.find(a => qLower.includes(a.name.toLowerCase()));
    if (matchedArea) {
      selectGuidedAddressSuggestion(matchedArea.lat, matchedArea.lng, matchedArea.name, matchedArea.road, matchedArea.name, matchedArea.pincode);
      showNotificationToast(`📍 Pin guided to ${matchedArea.name}! Drag pin to your exact building or gate.`);
      return;
    }

    showNotificationToast(`Could not find "${rawQ}". Tap '🗺️ Open in Google Maps' to pick and paste link.`);
  } catch (err) {
    console.warn("Search & Guide error:", err);
    showNotificationToast("Network error looking up address. Please drag pin manually.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origText;
    }
  }
}


// Close suggestions dropdown on outside click
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const box = document.getElementById('map-search-suggestions');
    const input = document.getElementById('map-search-input');
    if (box && !box.classList.contains('hidden')) {
      if (!box.contains(e.target) && e.target !== input) {
        box.classList.add('hidden');
      }
    }
  });
}

function updateMapDistanceBadge(lat, lng) {
  const pill = document.getElementById('map-live-pill');
  const btnSave = document.getElementById('btn-confirm-address-selection');
  const errBox = document.getElementById('modal-address-error');
  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 0;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 0;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  if (storeLat === 0 && storeLng === 0) {
    if (pill) {
      pill.className = "absolute top-2.5 left-2.5 z-[500] bg-emerald-50 text-emerald-800 px-3 py-1.5 rounded-full shadow-md border border-emerald-300 text-[11px] font-black flex items-center gap-1.5";
      pill.innerHTML = `<span>🟢</span> <span>Location Pin Placed</span>`;
    }
    if (btnSave) {
      btnSave.disabled = false;
      btnSave.className = "w-full bg-[#0C831F] hover:bg-emerald-800 active:scale-98 text-white py-3.5 rounded-2xl font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer";
      btnSave.innerHTML = `<span>✓ Confirm & Deliver to This Location</span>`;
    }
    if (errBox) errBox.classList.add('hidden');
    return { isWithin: true, distanceKm: 0 };
  }

  const dist = typeof calculateDistanceKm === 'function' ? calculateDistanceKm(storeLat, storeLng, lat, lng) : 0;
  const isWithin = dist <= maxRadiusKm;

  if (pill) {
    if (isWithin) {
      pill.className = "absolute top-2.5 left-2.5 z-[500] bg-emerald-50 text-emerald-900 px-3 py-1.5 rounded-full shadow-md border border-emerald-300 text-[11px] font-black flex items-center gap-1.5";
      pill.innerHTML = `<span>🟢</span> <span>${dist} km from store (Within 5 km Zone)</span>`;
    } else {
      pill.className = "absolute top-2.5 left-2.5 z-[500] bg-rose-50 text-rose-900 px-3 py-1.5 rounded-full shadow-md border border-rose-300 text-[11px] font-black flex items-center gap-1.5";
      pill.innerHTML = `<span>🚫</span> <span>${dist} km from store (Outside 5 km Limit)</span>`;
    }
  }

  if (btnSave) {
    if (isWithin) {
      btnSave.disabled = false;
      btnSave.className = "w-full bg-[#0C831F] hover:bg-emerald-800 active:scale-98 text-white py-3.5 rounded-2xl font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer";
      btnSave.innerHTML = `<span>✓ Confirm & Deliver to This Location (${dist} km)</span>`;
      if (errBox) errBox.classList.add('hidden');
    } else {
      btnSave.disabled = true;
      btnSave.className = "w-full bg-slate-300 text-slate-500 py-3.5 rounded-2xl font-black text-sm shadow-none transition-all flex items-center justify-center gap-2 cursor-not-allowed opacity-80";
      btnSave.innerHTML = `<span>🚫 Location is ${dist} km Away (Limit is ${maxRadiusKm} km)</span>`;
      if (errBox) {
        errBox.textContent = `This dropped pin is ${dist} km away. We deliver strictly within ${maxRadiusKm} km of our outlet. Please move the pin closer.`;
        errBox.classList.remove('hidden');
      }
    }
  }

  return { isWithin, distanceKm: dist };
}

function locateUserOnMap() {
  const btn = document.getElementById('btn-map-locate-gps');
  if (btn) btn.innerHTML = `<span>⏳ Locating...</span>`;

  if (!navigator.geolocation) {
    alert("Geolocation is not supported by your browser or device.");
    if (btn) btn.innerHTML = `<span>🎯 Locate Me</span>`;
    return;
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      state.userGpsCoords = { lat, lng };
      currentMapCoords = { lat, lng };

      panMapTo(lat, lng, 17);
      setMarkerPosition(lat, lng);
      reverseGeocode(lat, lng);
      if (btn) btn.innerHTML = `<span>✓ Found</span>`;
      setTimeout(() => { if (btn) btn.innerHTML = `<span>🎯 Locate Me</span>`; }, 2000);
    },
    (err) => {
      console.warn("Geolocation error:", err);
      alert("Unable to detect GPS position. Please drag the pin on the map to your location.");
      if (btn) btn.innerHTML = `<span>🎯 Locate Me</span>`;
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

async function reverseGeocode(lat, lng) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`, {
      headers: { 'Accept-Language': 'en' }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.address) {
        const road = data.address.road || data.address.pedestrian || data.address.suburb || data.address.neighbourhood || '';
        const suburb = data.address.suburb || data.address.neighbourhood || data.address.city_district || '';
        const combined = [road, suburb].filter(Boolean).join(', ');
        
        const streetInput = document.getElementById('map-input-street');
        if (streetInput && (!streetInput.value || streetInput.value.trim().length < 3)) {
          if (combined) streetInput.value = combined;
        }

        const ad1AreaLabel = document.getElementById('ad1-area-label');
        const ad1AreaSub = document.getElementById('ad1-area-sub');
        const ad1CompleteInput = document.getElementById('ad1-input-complete-address');
        if (ad1AreaLabel && combined) ad1AreaLabel.textContent = combined;
        if (ad1AreaSub && combined) ad1AreaSub.textContent = "Pinned area in Pune";
        if (ad1CompleteInput && (!ad1CompleteInput.value || ad1CompleteInput.value.length < 5)) {
          ad1CompleteInput.value = combined;
        }

        const pinInput = document.getElementById('map-input-pincode');
        if (pinInput && data.address.postcode && !pinInput.value) {
          pinInput.value = data.address.postcode;
        }
      }
    }
  } catch (e) {}
}

function setRecipientType(type) {
  currentRecipientType = type;
  const btnSelf = document.getElementById('btn-recipient-self');
  const btnFriend = document.getElementById('btn-recipient-friend');
  const friendFields = document.getElementById('friend-contact-fields');
  const selfFields = document.getElementById('self-contact-fields');

  if (type === 'friend') {
    if (btnFriend) {
      btnFriend.className = "py-2 px-3 rounded-xl border-2 border-blinkit-green bg-green-50/80 font-bold text-gray-900 text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer";
    }
    if (btnSelf) {
      btnSelf.className = "py-2 px-3 rounded-xl border-2 border-gray-200 bg-white hover:border-gray-300 font-bold text-gray-600 text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer";
    }
    if (friendFields) friendFields.classList.remove('hidden');
    if (selfFields) selfFields.classList.add('hidden');
    setMapAddressTag('Friend');
  } else {
    if (btnSelf) {
      btnSelf.className = "py-2 px-3 rounded-xl border-2 border-blinkit-green bg-green-50/80 font-bold text-gray-900 text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer";
    }
    if (btnFriend) {
      btnFriend.className = "py-2 px-3 rounded-xl border-2 border-gray-200 bg-white hover:border-gray-300 font-bold text-gray-600 text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer";
    }
    if (friendFields) friendFields.classList.add('hidden');
    if (selfFields) selfFields.classList.remove('hidden');
    setMapAddressTag('Home');
  }
}

function setMapAddressTag(tag) {
  currentAddressTag = tag;
  const tags = ['Home', 'Work', 'Friend', 'Hostel', 'Other'];
  tags.forEach(t => {
    const btn = document.getElementById(`tag-opt-${t.toLowerCase()}`);
    if (btn) {
      if (t.toLowerCase() === tag.toLowerCase()) {
        btn.className = "map-tag-btn px-2.5 py-1 rounded-xl border-2 border-[#0C831F] bg-green-50 font-bold text-gray-900 text-[11px] cursor-pointer shadow-2xs";
      } else {
        btn.className = "map-tag-btn px-2.5 py-1 rounded-xl border border-gray-200 bg-white font-semibold text-gray-700 text-[11px] cursor-pointer";
      }
    }
  });
}

let editingAddressId = null;

// =========================================================================
// BLINKIT-STYLE ADDRESS FLOW (SCREENS AD-1, AD-2, AD-3, AD-4)
// =========================================================================

// --- Helper: Reverse geocode to readable string ---
async function resolveGeocodedAddressText(lat, lng) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`, {
      headers: { 'Accept-Language': 'en' }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.display_name) {
        return data.display_name;
      }
    }
  } catch (e) {}
  return "Opposite Anand Tirth Society, Katraj - Kondhwa Rd, Kondhwa Budruk, Pune, Maharashtra";
}

// ================= SCREEN AD-4: CURRENT LOCATION CONFIRMATION =================
async function showCurrentLocationPrompt() {
  const modal = document.getElementById('current-location-prompt-modal');
  if (!modal) return;
  modal.classList.remove('hidden');

  const addrTextEl = document.getElementById('ad4-detected-address-text');
  
  if (state.deliveryAddress && (state.deliveryAddress.street || state.deliveryAddress.flat)) {
    const full = [state.deliveryAddress.flat, state.deliveryAddress.street, state.deliveryAddress.landmark ? 'Near ' + state.deliveryAddress.landmark : '', 'Pune'].filter(Boolean).join(', ');
    if (addrTextEl) addrTextEl.textContent = full;
  } else {
    if (navigator.geolocation) {
      if (addrTextEl) addrTextEl.textContent = "Detecting your current location GPS...";
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          state.userGpsCoords = { lat, lng };
          currentMapCoords = { lat, lng };
          const resolved = await resolveGeocodedAddressText(lat, lng);
          if (addrTextEl) {
            addrTextEl.textContent = resolved || "Rasiklal M Dhariwal English Medium School & Junior College, Opposite Anand Tirth Society, Katraj - Kondhwa Rd, Kondhwa Budruk, Pune, Maharashtra";
          }
        },
        () => {
          if (addrTextEl) {
            addrTextEl.textContent = "Rasiklal M Dhariwal English Medium School & Junior College, Opposite Anand Tirth Society, Katraj - Kondhwa Rd, Kondhwa Budruk, Pune, Maharashtra";
          }
        },
        { timeout: 6000, enableHighAccuracy: true }
      );
    } else {
      if (addrTextEl) {
        addrTextEl.textContent = "Rasiklal M Dhariwal English Medium School & Junior College, Opposite Anand Tirth Society, Katraj - Kondhwa Rd, Kondhwa Budruk, Pune, Maharashtra";
      }
    }
  }
}

function closeCurrentLocationPrompt() {
  const modal = document.getElementById('current-location-prompt-modal');
  if (modal) modal.classList.add('hidden');
}

async function confirmCurrentLocationDelivery() {
  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  const lat = (state.userGpsCoords?.lat && state.userGpsCoords.lat !== 0) ? state.userGpsCoords.lat : 18.455585;
  const lng = (state.userGpsCoords?.lng && state.userGpsCoords.lng !== 0) ? state.userGpsCoords.lng : 73.873529;

  const distanceKm = calculateDistanceKm(storeLat, storeLng, lat, lng);
  if (distanceKm > maxRadiusKm) {
    alert(`🚫 Outside Delivery Zone!\n\nYour detected location is ${distanceKm} km from our outlet (Limit: ${maxRadiusKm} km).\nPlease select an address within 5.0 km.`);
    closeCurrentLocationPrompt();
    openAddressBookModal();
    return;
  }

  const addrText = document.getElementById('ad4-detected-address-text')?.textContent.trim() || 
    "Rasiklal M Dhariwal English Medium School & Junior College, Opposite Anand Tirth Society, Katraj - Kondhwa Rd, Kondhwa Budruk, Pune";

  const userPhone = state.currentUser?.phone ? String(state.currentUser.phone).replace(/\D/g, '').slice(-10) : '';
  const userName = state.currentUser?.name || 'Customer';

  const newAddress = {
    id: 'addr_' + Date.now(),
    tag: 'Current Location',
    receiverName: userName,
    receiverPhone: userPhone || '',
    placedByName: userName,
    placedByPhone: userPhone || '',
    isFriendOrder: false,
    flat: 'Current Location',
    street: addrText,
    landmark: 'Opposite Anand Tirth Society',
    pincode: '411048',
    lat,
    lng,
    distanceKm,
    isWithinZone: true,
    isDefault: true,
    createdAt: new Date().toISOString()
  };

  if (!state.currentUser) {
    state.currentUser = {
      id: 'usr_' + Date.now().toString().slice(-4),
      name: userName,
      phone: userPhone || '',
      savedAddresses: []
    };
  }
  if (!Array.isArray(state.currentUser.savedAddresses)) {
    state.currentUser.savedAddresses = [];
  }
  state.currentUser.savedAddresses.forEach(a => a.isDefault = false);
  state.currentUser.savedAddresses.unshift(newAddress);

  state.deliveryAddress = newAddress;
  state.selectedAddressId = newAddress.id;

  try {
    localStorage.setItem('Rasoee_address', JSON.stringify(newAddress));
    localStorage.setItem('Rasoee_current_user', JSON.stringify(state.currentUser));
    if (userPhone && typeof syncCustomerToCloud === 'function') {
      syncCustomerToCloud(state.currentUser);
    }
  } catch (e) {}

  closeCurrentLocationPrompt();
  renderSelectedAddressInDrawer();
  updateCheckoutButtonText();
  showNotificationToast("✓ Delivering to your current location (Under 5 km)");
}

function rejectCurrentLocationPrompt() {
  closeCurrentLocationPrompt();
  openAddressBookModal();
}

// ================= SCREEN AD-3: "MY ADDRESSES" =================
function openAddressBookModal() {
  const modal = document.getElementById('address-book-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  renderAddressBookCards();
}

function closeAddressBookModal() {
  const modal = document.getElementById('address-book-modal');
  if (modal) modal.classList.add('hidden');
}

function renderAddressBookCards() {
  const container = document.getElementById('ad3-saved-addresses-list');
  if (!container) return;

  const addresses = (state.currentUser && Array.isArray(state.currentUser.savedAddresses)) ? state.currentUser.savedAddresses : [];
  
  if (addresses.length === 0) {
    container.innerHTML = `
      <div class="p-5 text-center text-gray-500 border-2 border-dashed border-gray-200 rounded-2xl space-y-2 bg-white">
        <span class="text-3xl block">📍</span>
        <div class="font-black text-gray-800 text-xs">No saved addresses found</div>
        <p class="text-[11px] text-gray-500">Tap "+ Add new address" above or choose your current location!</p>
        <button type="button" onclick="openAddressFormModal(null)" class="mt-2 px-4 py-2 bg-[#0C831F] text-white rounded-xl text-xs font-bold cursor-pointer shadow-xs">
          ➕ Add First Address
        </button>
      </div>
    `;
    return;
  }

  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  const currentSelectedId = state.selectedAddressId || state.deliveryAddress?.id || (addresses[0] ? addresses[0].id : null);

  container.innerHTML = addresses.map((addr, idx) => {
    const isSelected = addr.id === currentSelectedId;
    let dist = addr.distanceKm;
    if (dist == null && storeLat !== 0 && storeLng !== 0 && addr.lat && addr.lng) {
      dist = calculateDistanceKm(storeLat, storeLng, addr.lat, addr.lng);
      addr.distanceKm = dist;
    }

    let distBadgeText = 'In Zone';
    if (dist != null) {
      if (dist < 1.0) {
        distBadgeText = (dist * 1000).toFixed(2) + ' m';
      } else {
        distBadgeText = dist.toFixed(1) + ' km';
      }
    }

    const isWithin = dist != null ? (dist <= maxRadiusKm) : true;
    const tag = addr.tag || (addr.isFriendOrder ? 'Friend' : 'Home');
    const isFrequent = idx === 1 || tag === 'Home';

    const leftBadge = isSelected ? `
      <div class="w-16 h-16 rounded-2xl bg-[#E8F5E9] border border-[#C8E6C9] flex flex-col items-center justify-center relative flex-shrink-0 shadow-2xs">
        <span class="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-[#0C831F] text-white text-[10px] font-black flex items-center justify-center shadow-xs">
          ✓
        </span>
        <span class="text-xl">📍</span>
        <span class="text-[9px] font-black text-[#0C831F] leading-tight mt-0.5">You're here</span>
      </div>
    ` : `
      <div class="w-16 h-16 rounded-2xl bg-[#FFF9E6] border border-[#FFE8B2] flex flex-col items-center justify-center relative flex-shrink-0 shadow-2xs">
        <span class="text-xl">🏠</span>
        <span class="text-[9px] font-extrabold text-[#785E00] leading-tight mt-0.5 truncate max-w-[56px] text-center">${distBadgeText}</span>
      </div>
    `;

    const fullAddr = [addr.flat, addr.street, addr.landmark ? 'Near ' + addr.landmark : ''].filter(Boolean).join(', ');
    const phone = addr.receiverPhone || state.currentUser?.phone || '';

    return `
      <div class="p-3.5 rounded-2xl bg-white border-2 ${isSelected ? 'border-[#0C831F] shadow-sm' : 'border-gray-200 hover:border-gray-300'} transition-all space-y-2">
        <div class="flex items-start justify-between gap-3">
          ${leftBadge}

          <div class="flex-1 min-w-0 space-y-1 cursor-pointer" onclick="selectSavedAddress('${addr.id}')">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-black text-sm text-gray-900">${escapeHtml(tag)}</span>
              ${isFrequent ? '<span class="bg-[#E0F2F1] text-[#00695C] text-[10px] font-bold px-2 py-0.5 rounded-full">Frequently used</span>' : ''}
              ${!isWithin ? '<span class="bg-rose-100 text-rose-800 text-[10px] font-bold px-2 py-0.5 rounded-full">Out of 5km zone</span>' : ''}
            </div>
            
            <p class="text-[11px] text-gray-700 leading-snug line-clamp-2">
              ${escapeHtml(fullAddr)}
            </p>
            
            ${phone ? `
            <div class="text-[11px] text-gray-500 font-semibold">
              Phone number: <strong class="text-gray-800">${escapeHtml(phone)}</strong>
            </div>` : ''}

            ${idx === 1 ? '<div class="text-[10px] text-gray-400">Last ordered 3 weeks ago</div>' : ''}
          </div>

          <div class="text-gray-400 text-sm flex-shrink-0" title="Saved Location">
            📌
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-gray-100">
          <div class="flex items-center gap-3">
            <button 
              type="button" 
              onclick="showAddressActionMenu('${addr.id}', event)" 
              class="w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-black text-xs flex items-center justify-center transition-colors cursor-pointer"
              title="Edit / Delete Options"
            >
              •••
            </button>

            <button 
              type="button" 
              onclick="shareAddress('${addr.id}')" 
              class="w-7 h-7 rounded-full bg-gray-100 hover:bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center transition-colors cursor-pointer"
              title="Share Address"
            >
              ↗
            </button>
          </div>

          <div>
            ${isSelected ? `
              <span class="inline-flex items-center gap-1 text-[11px] font-black text-[#0C831F] bg-green-50 px-2.5 py-1 rounded-xl border border-green-200">
                ✓ Active Delivery
              </span>
            ` : `
              <button 
                type="button" 
                onclick="selectSavedAddress('${addr.id}')" 
                class="px-3 py-1 bg-[#0C831F] hover:bg-emerald-800 active:scale-95 text-white font-extrabold text-[11px] rounded-xl transition-all shadow-2xs cursor-pointer"
              >
                Deliver Here
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function requestAddressViaWhatsApp() {
  const storeName = state.config?.storeName || 'Rasoee Fresh Supermarket';
  const rawMsg = typeof renderWhatsAppTemplate === 'function'
    ? renderWhatsAppTemplate('requestAddress', { storeName })
    : `Hi! Please send me your complete delivery address so I can send fresh groceries from ${storeName} directly to your doorstep 🛒🥦`;
  window.open(`https://wa.me/?text=${encodeURIComponent(rawMsg)}`, '_blank');
}

function importAddressPrompt() {
  const pasted = prompt("Paste your complete address, Google Maps link, or Zomato address below:");
  if (pasted && pasted.trim()) {
    openAddressFormModal(null, pasted.trim());
  }
}

function shareAddress(addrId) {
  const addresses = (state.currentUser && Array.isArray(state.currentUser.savedAddresses)) ? state.currentUser.savedAddresses : [];
  const addr = addresses.find(a => a.id === addrId) || state.deliveryAddress;
  if (!addr) return;
  const full = `${addr.receiverName ? addr.receiverName + ' - ' : ''}${addr.flat ? addr.flat + ', ' : ''}${addr.street || ''}${addr.landmark ? ', Near ' + addr.landmark : ''}, Pune (Phone: ${addr.receiverPhone || ''})`;
  const shareText = `Delivery Address: ${full}`;
  if (navigator.share) {
    navigator.share({ title: 'My Delivery Address', text: shareText }).catch(() => {});
  } else {
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank');
  }
}

function showAddressActionMenu(id, event) {
  if (event) event.stopPropagation();
  const choice = prompt("Address Options:\n1. Type 'E' to Edit Address\n2. Type 'D' to Delete Address\n3. Type 'S' to Set as Default", "E");
  if (!choice) return;
  const val = choice.trim().toUpperCase();
  if (val === 'E') {
    closeAddressBookModal();
    openAddressFormModal(id);
  } else if (val === 'D') {
    if (confirm("Are you sure you want to delete this address?")) {
      deleteSavedAddress(id);
      renderAddressBookCards();
    }
  } else if (val === 'S') {
    selectSavedAddress(id);
    renderAddressBookCards();
  }
}

// ================= SCREEN AD-1: "ADD ADDRESS DETAILS" =================
let ad1RecipientType = 'self';

function openAddressFormModal(editId = null, prefillAddress = null) {
  editingAddressId = editId;
  const modal = document.getElementById('address-form-modal');
  if (!modal) return;

  const titleEl = document.getElementById('ad1-modal-title');
  const flatInput = document.getElementById('ad1-input-flat');
  const streetInput = document.getElementById('ad1-input-street');
  const landmarkInput = document.getElementById('ad1-input-landmark');
  const areaInput = document.getElementById('ad1-input-area');
  const pincodeInput = document.getElementById('ad1-input-pincode');
  const mapsLinkInput = document.getElementById('ad1-input-maps-link');
  const recNameInput = document.getElementById('ad1-receiver-name');
  const recPhoneInput = document.getElementById('ad1-receiver-phone');
  const selfNameInput = document.getElementById('ad1-self-name');
  const selfPhoneInput = document.getElementById('ad1-self-phone');
  const errBox = document.getElementById('ad1-modal-error');
  const btnSave = document.getElementById('btn-ad1-save');

  if (errBox) { errBox.textContent = ''; errBox.classList.add('hidden'); }

  const userPhone = state.currentUser?.phone ? String(state.currentUser.phone).replace(/\D/g, '').slice(-10) : '';
  const userName = state.currentUser?.name || '';
  if (selfNameInput) selfNameInput.value = userName;
  if (selfPhoneInput) selfPhoneInput.value = userPhone;

  if (editId) {
    if (titleEl) titleEl.textContent = "Edit address details";
    if (btnSave) btnSave.textContent = "Update Address";
    const addresses = (state.currentUser && Array.isArray(state.currentUser.savedAddresses)) ? state.currentUser.savedAddresses : [];
    const addr = addresses.find(a => a.id === editId);
    if (addr) {
      if (flatInput) flatInput.value = addr.flat || '';
      if (streetInput) streetInput.value = addr.street || '';
      if (landmarkInput) landmarkInput.value = addr.landmark || '';
      if (areaInput) areaInput.value = addr.area || 'Kondhwa, Pune';
      if (pincodeInput) pincodeInput.value = addr.pincode || '411048';
      if (mapsLinkInput) mapsLinkInput.value = addr.mapsLink || '';
      setMapAddressTag(addr.tag || 'Home');
      if (addr.isFriendOrder || addr.tag === 'Friend' || (addr.receiverPhone && userPhone && addr.receiverPhone !== userPhone)) {
        handleAd1RecipientChange('someone');
        if (recNameInput) recNameInput.value = addr.receiverName || '';
        if (recPhoneInput) recPhoneInput.value = addr.receiverPhone || '';
      } else {
        handleAd1RecipientChange('self');
        if (selfNameInput) selfNameInput.value = addr.receiverName || userName || '';
        if (selfPhoneInput) selfPhoneInput.value = (addr.receiverPhone || userPhone || '').replace(/\D/g, '').slice(-10);
      }
      const lat = parseFloat(addr.lat) || 18.455585;
      const lng = parseFloat(addr.lng) || 73.873529;
      currentMapCoords = { lat, lng };
    }
  } else {
    if (titleEl) titleEl.textContent = "Add address details";
    if (btnSave) btnSave.textContent = "Save Address";
    if (flatInput) flatInput.value = prefillAddress || '';
    if (streetInput) streetInput.value = '';
    if (landmarkInput) landmarkInput.value = '';
    if (areaInput) areaInput.value = 'Kondhwa, Pune';
    if (pincodeInput) pincodeInput.value = '411048';
    if (mapsLinkInput) mapsLinkInput.value = '';
    if (recNameInput) recNameInput.value = '';
    if (recPhoneInput) recPhoneInput.value = '';
    handleAd1RecipientChange('self');
    setMapAddressTag('Home');

    const cfg = state.config?.deliveryZone || {};
    const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
    const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
    const initLat = (state.userGpsCoords?.lat && state.userGpsCoords.lat !== 0) ? state.userGpsCoords.lat : storeLat;
    const initLng = (state.userGpsCoords?.lng && state.userGpsCoords.lng !== 0) ? state.userGpsCoords.lng : storeLng;
    currentMapCoords = { lat: initLat, lng: initLng };
  }

  modal.classList.remove('hidden');
}

function closeAddressFormModal() {
  const modal = document.getElementById('address-form-modal');
  if (modal) modal.classList.add('hidden');
}

function toggleAreaMapSelector() {
  // Retained for backward-compatibility
}

function handleAd1RecipientChange(type) {
  ad1RecipientType = type;
  const selfFields = document.getElementById('ad1-myself-fields');
  const someoneFields = document.getElementById('ad1-someone-fields');
  const radioSelf = document.getElementById('ad1-radio-self');
  const radioSomeone = document.getElementById('ad1-radio-someone');

  if (type === 'self') {
    if (radioSelf) radioSelf.checked = true;
    if (radioSomeone) radioSomeone.checked = false;
    if (selfFields) selfFields.classList.remove('hidden');
    if (someoneFields) someoneFields.classList.add('hidden');
    setMapAddressTag('Home');
  } else {
    if (radioSomeone) radioSomeone.checked = true;
    if (radioSelf) radioSelf.checked = false;
    if (someoneFields) someoneFields.classList.remove('hidden');
    if (selfFields) selfFields.classList.add('hidden');
    setMapAddressTag('Friend');
  }
}

function handleMapsLinkPaste(val) {
  if (!val || val.length < 5) return;
  const coordsMatch = val.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || val.match(/q=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (coordsMatch) {
    currentMapCoords = { lat: parseFloat(coordsMatch[1]), lng: parseFloat(coordsMatch[2]) };
  }
}

async function handleAd1FormSubmit() {
  const isSomeone = ad1RecipientType === 'someone';
  const errBox = document.getElementById('ad1-modal-error');
  if (errBox) errBox.classList.add('hidden');

  let receiverName = '';
  let receiverPhone = '';

  const userPhone = state.currentUser?.phone ? String(state.currentUser.phone).replace(/\D/g, '').slice(-10) : '';
  const userName = state.currentUser?.name || '';

  if (isSomeone) {
    receiverName = document.getElementById('ad1-receiver-name')?.value.trim();
    receiverPhone = document.getElementById('ad1-receiver-phone')?.value.trim().replace(/\D/g, '').slice(-10);
    if (!receiverName || !receiverPhone || receiverPhone.length !== 10) {
      if (errBox) {
        errBox.textContent = "Please enter receiver's full name and valid 10-digit mobile number so rider can contact them.";
        errBox.classList.remove('hidden');
      } else {
        alert("Please enter receiver's name and 10-digit phone number.");
      }
      return;
    }
  } else {
    receiverName = document.getElementById('ad1-self-name')?.value.trim() || userName || 'Customer';
    const enteredSelfPhone = document.getElementById('ad1-self-phone')?.value.trim().replace(/\D/g, '').slice(-10);
    receiverPhone = enteredSelfPhone || userPhone;
    if (!receiverPhone || receiverPhone.length !== 10) {
      if (errBox) {
        errBox.textContent = "Please enter your valid 10-digit mobile number so rider can reach you.";
        errBox.classList.remove('hidden');
      } else {
        alert("Please enter your 10-digit mobile number.");
      }
      return;
    }
  }

  const flat = document.getElementById('ad1-input-flat')?.value.trim();
  const street = document.getElementById('ad1-input-street')?.value.trim();
  const landmark = document.getElementById('ad1-input-landmark')?.value.trim() || '';
  const area = document.getElementById('ad1-input-area')?.value.trim() || 'Kondhwa, Pune';
  const pincode = document.getElementById('ad1-input-pincode')?.value.trim() || '411048';
  const mapsLink = document.getElementById('ad1-input-maps-link')?.value.trim() || '';

  if (!flat || flat.length < 2) {
    if (errBox) {
      errBox.textContent = "Please enter Building, House, Flat or Floor details.";
      errBox.classList.remove('hidden');
    } else {
      alert("Please enter Building / Flat details.");
    }
    return;
  }

  if (!street || street.length < 2) {
    if (errBox) {
      errBox.textContent = "Please enter Street, Road, Society or Locality details.";
      errBox.classList.remove('hidden');
    } else {
      alert("Please enter Street / Locality details.");
    }
    return;
  }

  // Calculate coordinates & distance
  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  let lat = storeLat;
  let lng = storeLng;
  let distanceKm = 0.5;

  if (mapsLink) {
    const coordsMatch = mapsLink.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || mapsLink.match(/q=(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (coordsMatch) {
      lat = parseFloat(coordsMatch[1]);
      lng = parseFloat(coordsMatch[2]);
      distanceKm = calculateDistanceKm(storeLat, storeLng, lat, lng);
    }
  } else if (state.userGpsCoords?.lat && state.userGpsCoords.lat !== 0) {
    const gpsDist = calculateDistanceKm(storeLat, storeLng, state.userGpsCoords.lat, state.userGpsCoords.lng);
    if (gpsDist <= maxRadiusKm) {
      lat = state.userGpsCoords.lat;
      lng = state.userGpsCoords.lng;
      distanceKm = gpsDist;
    }
  }

  const addressId = editingAddressId || ('addr_' + Date.now());
  const newAddress = {
    id: addressId,
    tag: currentAddressTag || (isSomeone ? 'Friend' : 'Home'),
    receiverName,
    receiverPhone,
    placedByName: userName || receiverName,
    placedByPhone: userPhone || receiverPhone,
    isFriendOrder: isSomeone,
    flat,
    street,
    landmark,
    area,
    pincode,
    mapsLink,
    lat,
    lng,
    distanceKm: Math.round(distanceKm * 100) / 100,
    isWithinZone: true,
    isDefault: true,
    createdAt: new Date().toISOString()
  };

  const targetUserPhone = isSomeone ? (userPhone || receiverPhone) : receiverPhone;
  const targetUserName = isSomeone ? (userName || 'Customer') : receiverName;

  if (!state.currentUser) {
    let existingProfile = typeof findCustomerLocally === 'function' ? findCustomerLocally(targetUserPhone) : null;
    if (existingProfile) {
      state.currentUser = {
        ...existingProfile,
        id: existingProfile.id || ('usr_' + targetUserPhone),
        phone: targetUserPhone,
        name: (targetUserName && targetUserName !== 'Customer') ? targetUserName : (existingProfile.name || 'Customer'),
        savedAddresses: Array.isArray(existingProfile.savedAddresses) ? existingProfile.savedAddresses : []
      };
    } else {
      state.currentUser = {
        id: 'usr_' + targetUserPhone,
        name: targetUserName,
        phone: targetUserPhone,
        savedAddresses: []
      };
    }
  } else {
    if (!isSomeone) {
      if (receiverName && receiverName !== 'Customer') state.currentUser.name = receiverName;
      if (receiverPhone) state.currentUser.phone = receiverPhone;
    }
    state.currentUser.id = state.currentUser.id || ('usr_' + (state.currentUser.phone || targetUserPhone));
  }
  if (!Array.isArray(state.currentUser.savedAddresses)) {
    state.currentUser.savedAddresses = [];
  }

  if (editingAddressId) {
    const existingIdx = state.currentUser.savedAddresses.findIndex(a => a.id === editingAddressId);
    if (existingIdx >= 0) {
      state.currentUser.savedAddresses[existingIdx] = newAddress;
    } else {
      state.currentUser.savedAddresses.unshift(newAddress);
    }
  } else {
    state.currentUser.savedAddresses.forEach(a => a.isDefault = false);
    state.currentUser.savedAddresses.unshift(newAddress);
  }

  editingAddressId = null;
  state.deliveryAddress = newAddress;
  state.selectedAddressId = addressId;

  try {
    localStorage.setItem('Rasoee_address', JSON.stringify(newAddress));
    localStorage.setItem('Rasoee_current_user', JSON.stringify(state.currentUser));
    let users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
    const finalPhone = String(state.currentUser.phone || targetUserPhone).replace(/\D/g, '').slice(-10);
    const uIdx = users.findIndex(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === finalPhone);
    if (uIdx >= 0) {
      users[uIdx] = {
        ...users[uIdx],
        ...state.currentUser,
        phone: finalPhone,
        savedAddresses: state.currentUser.savedAddresses,
        name: state.currentUser.name || users[uIdx].name
      };
    } else {
      users.push({ ...state.currentUser, phone: finalPhone });
    }
    if (typeof deduplicateUsers === 'function') {
      users = deduplicateUsers(users);
    }
    localStorage.setItem('Rasoee_users', JSON.stringify(users));
  } catch (e) {}

  const syncPhone = String(state.currentUser?.phone || targetUserPhone).replace(/\D/g, '').slice(-10);
  if (syncPhone && typeof syncCustomerToCloud === 'function') {
    syncCustomerToCloud(state.currentUser);
  }

  closeAddressFormModal();
  renderSelectedAddressInDrawer();
  updateCheckoutButtonText();
  showNotificationToast("✓ Delivery address saved and selected!");
}

function openAddressPickerModal() {
  const hasSaved = state.currentUser && Array.isArray(state.currentUser.savedAddresses) && state.currentUser.savedAddresses.length > 0;
  if (hasSaved) {
    openAddressBookModal();
  } else {
    showCurrentLocationPrompt();
  }
}

function openAddressPickerModalForNew() {
  openAddressFormModal(null);
}

function closeAddressPickerModal() {
  closeAddressBookModal();
  closeAddressFormModal();
  closeCurrentLocationPrompt();
}

function toggleAccountOrdersView(show) {
  const container = document.getElementById('account-view-orders');
  if (container) {
    container.scrollIntoView({ behavior: 'smooth' });
  }
}

function selectSavedAddress(id) {
  const addresses = (state.currentUser && Array.isArray(state.currentUser.savedAddresses)) ? state.currentUser.savedAddresses : [];
  const found = addresses.find(a => a.id === id);
  if (!found) return;

  const cfg = state.config?.deliveryZone || {};
  const storeLat = parseFloat(cfg.storeCoordinates?.lat) || 18.455585;
  const storeLng = parseFloat(cfg.storeCoordinates?.lng) || 73.873529;
  const maxRadiusKm = parseFloat(cfg.maxRadiusKm) || 5.0;

  if (storeLat !== 0 && storeLng !== 0 && found.lat && found.lng) {
    const dist = calculateDistanceKm(storeLat, storeLng, found.lat, found.lng);
    found.distanceKm = dist;
    if (dist > maxRadiusKm) {
      alert(`🚫 Cannot deliver to this address!\n\nThis address is ${dist} km away, which exceeds our ${maxRadiusKm} km delivery limit.\nPlease choose an address within 5.0 km.`);
      return;
    }
  }

  state.deliveryAddress = found;
  state.selectedAddressId = id;
  localStorage.setItem('Rasoee_address', JSON.stringify(found));
  closeAddressBookModal();
  closeAddressPickerModal();
  renderSelectedAddressInDrawer();
  updateCheckoutButtonText();
  showNotificationToast("✓ Delivery location changed to " + (found.tag || 'Saved Address'));
}

function deleteSavedAddress(idOrIndex) {
  if (!state.currentUser || !Array.isArray(state.currentUser.savedAddresses)) return;
  
  let targetId = null;
  if (typeof idOrIndex === 'number') {
    const item = state.currentUser.savedAddresses[idOrIndex];
    if (item) targetId = item.id;
    state.currentUser.savedAddresses.splice(idOrIndex, 1);
  } else {
    targetId = idOrIndex;
    state.currentUser.savedAddresses = state.currentUser.savedAddresses.filter(a => a.id !== targetId);
  }

  const userPhone = state.currentUser?.phone ? String(state.currentUser.phone).replace(/\D/g, '').slice(-10) : '';

  try {
    localStorage.setItem('Rasoee_current_user', JSON.stringify(state.currentUser));
    let users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
    const uIdx = users.findIndex(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === userPhone);
    if (uIdx >= 0) {
      users[uIdx].savedAddresses = state.currentUser.savedAddresses;
      localStorage.setItem('Rasoee_users', JSON.stringify(users));
    }
    if (userPhone && typeof syncCustomerToCloud === 'function') {
      syncCustomerToCloud(state.currentUser);
    }
  } catch (e) {}

  renderAddressBookCards();
  if (typeof renderSavedAddressesList === 'function') {
    renderSavedAddressesList();
  }

  if (state.selectedAddressId === targetId || (state.deliveryAddress && state.deliveryAddress.id === targetId)) {
    state.deliveryAddress = state.currentUser.savedAddresses[0] || null;
    state.selectedAddressId = state.deliveryAddress ? state.deliveryAddress.id : null;
    if (state.deliveryAddress) {
      localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress));
    } else {
      localStorage.removeItem('Rasoee_address');
    }
    renderSelectedAddressInDrawer();
    updateCheckoutButtonText();
  }
}

function renderSelectedAddressInDrawer() {
  const container = document.getElementById('drawer-selected-address-card');
  const headerLabel = document.getElementById('header-delivery-address-label');
  const drawerAddrSub = document.getElementById('account-drawer-addr-sub');

  const addr = state.deliveryAddress;

  if (headerLabel) {
    if (addr && (addr.flat || addr.street)) {
      const short = (addr.flat || addr.street.split(',')[0]).trim();
      headerLabel.textContent = `${short}, Kondhwa`;
    } else {
      headerLabel.textContent = "Select location";
    }
  }

  if (drawerAddrSub) {
    if (addr && (addr.flat || addr.street)) {
      drawerAddrSub.textContent = [addr.flat, addr.street].filter(Boolean).join(', ');
    } else {
      drawerAddrSub.textContent = "Manage saved delivery addresses";
    }
  }

  if (!container) return;

  if (!addr || (!addr.flat && !addr.street)) {
    container.innerHTML = `
      <button type="button" onclick="showCurrentLocationPrompt()" class="w-full bg-emerald-50/80 hover:bg-emerald-100/80 border-2 border-dashed border-emerald-400 rounded-2xl p-4 text-center cursor-pointer transition-all group">
        <span class="text-2xl block mb-1 group-hover:scale-110 transition-transform">📍</span>
        <div class="text-xs font-black text-emerald-900">Add Delivery Location (Within 5 km)</div>
        <div class="text-[11px] text-emerald-700">Drop pin on map or select saved address</div>
      </button>
    `;
    return;
  }

  const isFriend = addr.isFriendOrder || addr.tag === 'Friend';
  const tagIcons = { Home: '🏠', Work: '🏢', Friend: '🎁', Hostel: '📍', Other: '📍' };
  const tagIcon = tagIcons[addr.tag] || '📍';
  const distText = addr.distanceKm != null ? `${addr.distanceKm} km from store` : 'Inside 5 km';

  container.innerHTML = `
    <div class="bg-gradient-to-r from-emerald-50/90 to-teal-50/90 border border-emerald-200 rounded-2xl p-3.5 space-y-2">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-xs font-black px-2 py-0.5 rounded-lg bg-emerald-200 text-emerald-950 uppercase flex items-center gap-1">
            <span>${tagIcon}</span> <span>${addr.tag || 'Home'}</span>
          </span>
          <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${addr.isWithinZone !== false ? 'bg-green-100 text-green-800 border border-green-200' : 'bg-red-100 text-red-800 border border-red-200'}">
            🟢 ${distText}
          </span>
          ${isFriend ? '<span class="text-[10px] font-black bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full border border-amber-300">🎁 Friend Order</span>' : ''}
        </div>
        <button type="button" onclick="openAddressBookModal()" class="text-xs font-bold text-blinkit-green hover:underline cursor-pointer">
          Change ✏️
        </button>
      </div>

      <div class="space-y-0.5">
        <div class="text-xs font-black text-gray-900 flex items-center gap-1">
          <span>Deliver To:</span>
          <span>${escapeHtml(addr.receiverName || state.currentUser?.name || 'Customer')}</span>
          <span class="text-gray-500 font-mono font-normal">(${addr.receiverPhone || state.currentUser?.phone || ''})</span>
        </div>
        <div class="text-[11px] text-gray-600 leading-tight">
          ${escapeHtml(addr.flat ? addr.flat + ', ' : '')}${escapeHtml(addr.street || '')}${addr.landmark ? ', Near ' + escapeHtml(addr.landmark) : ''}
        </div>
      </div>
    </div>
  `;
}


function updateCheckoutButtonText() {
  const summary = getCartSummary();
  const btn = document.getElementById('btn-checkout-primary');
  const btnIcon = document.getElementById('btn-checkout-icon');
  const btnLabel = document.getElementById('btn-checkout-label');
  const btnSub = document.getElementById('btn-checkout-sub');
  const zoneBadge = document.getElementById('delivery-zone-live-badge');

  if (!btn || !btnLabel) return;

  const addr = state.deliveryAddress;
  const hasAddress = addr && (addr.flat || addr.street);

  // If no address selected yet, prompt user to add address
  if (!hasAddress) {
    if (zoneBadge) zoneBadge.classList.add('hidden');
    btn.disabled = false;
    btn.className = "w-full bg-[#0C831F] hover:bg-emerald-800 text-white py-2.5 px-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-between shadow-md hover:shadow-lg active:scale-98 transition-all cursor-pointer";
    if (btnIcon) btnIcon.innerHTML = `<span class="text-base sm:text-lg">📍</span>`;
    btnLabel.textContent = `Select Delivery Address (Within 5 km)`;
    if (btnSub) btnSub.textContent = `Set delivery address to verify zone`;
    return;
  }

  const zoneCheck = validateDeliveryZone();

  if (zoneBadge) {
    zoneBadge.classList.remove('hidden');
    if (zoneCheck.isWithin) {
      zoneBadge.className = "bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-2 text-xs font-bold flex items-center justify-between";
      zoneBadge.innerHTML = `
        <span class="flex items-center gap-1.5"><span>🟢</span> <span>${zoneCheck.message}</span></span>
        <span class="text-[10px] bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded-full uppercase font-black">Within 5 km</span>
      `;
    } else {
      zoneBadge.className = "bg-rose-50 border border-rose-300 text-rose-800 rounded-xl p-2 text-xs font-bold flex items-center justify-between";
      zoneBadge.innerHTML = `
        <span class="flex items-center gap-1.5"><span>🚫</span> <span>${zoneCheck.message}</span></span>
        <span class="text-[10px] bg-rose-200 text-rose-900 px-2 py-0.5 rounded-full uppercase font-black">Blocked (> 5 km)</span>
      `;
    }
  }

  // Enforce 5 km Boundary: Disable checkout button if outside zone
  if (!zoneCheck.isWithin) {
    btn.disabled = true;
    btn.className = "w-full bg-slate-300 text-slate-500 py-2.5 px-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-between shadow-none cursor-not-allowed opacity-80";
    if (btnIcon) btnIcon.innerHTML = `<span class="text-base sm:text-lg">🚫</span>`;
    btnLabel.textContent = `Delivery Not Available (> 5 km)`;
    if (btnSub) btnSub.textContent = `Address is beyond 5.0 km outlet boundary`;
    return;
  }

  btn.disabled = false;
  btn.className = "w-full bg-[#25D366] hover:bg-[#20ba59] text-white py-2.5 px-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-between shadow-md hover:shadow-lg active:scale-98 transition-all cursor-pointer";
  if (btnIcon) btnIcon.innerHTML = `<span class="text-base sm:text-lg">🛵</span>`;
  btnLabel.textContent = `Place Order (Pay ₹${summary.grandTotal} on Delivery)`;
  if (btnSub) btnSub.textContent = `Cash or UPI to Rider at Doorstep`;
}

function renderCartDrawerContent(summary) {
  const drawerItems = document.getElementById('drawer-items-list');
  const drawerBill = document.getElementById('drawer-bill-details');
  const emptyState = document.getElementById('drawer-empty-state');
  const filledState = document.getElementById('drawer-filled-state');
  const freeProgress = document.getElementById('free-delivery-progress');

  if (!drawerItems || !drawerBill) return;

  if (summary.itemCount === 0) {
    if (emptyState) emptyState.classList.remove('hidden');
    if (filledState) filledState.classList.add('hidden');
    return;
  }

  if (emptyState) emptyState.classList.add('hidden');
  if (filledState) filledState.classList.remove('hidden');

  // Free delivery progress bar
  if (freeProgress) {
    if (summary.isFreeDelivery) {
      freeProgress.innerHTML = `
        <div class="bg-green-50 border border-green-200 text-green-800 rounded-xl p-3 text-xs sm:text-sm font-semibold flex items-center gap-2">
          <span>🎉</span>
          <span>Yay! You've unlocked <strong>FREE Standard Delivery</strong>!</span>
        </div>
      `;
    } else {
      const percentage = Math.min(100, Math.round((summary.subtotal / summary.freeDeliveryThreshold) * 100));
      freeProgress.innerHTML = `
        <div class="bg-amber-50 border border-amber-200 rounded-xl p-3">
          <div class="flex items-center justify-between text-xs text-amber-900 font-semibold mb-1.5">
            <span>Add ₹${summary.amountNeededForFreeDelivery} more for <strong>FREE Delivery</strong></span>
            <span>${percentage}%</span>
          </div>
          <div class="w-full bg-amber-200 rounded-full h-2 overflow-hidden">
            <div class="bg-[#0C831F] h-2 rounded-full transition-all duration-300" style="width: ${percentage}%"></div>
          </div>
        </div>
      `;
    }
  }

  // Items List
  drawerItems.innerHTML = summary.items.map(({ product, qty, total }) => `
    <div class="flex items-center justify-between gap-3 p-3 bg-white rounded-xl border border-gray-100">
      <img src="${product.image}" class="w-14 h-14 object-contain rounded-xl bg-white border border-gray-100 p-1 flex-shrink-0" onerror="this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=400&auto=format&fit=crop&q=80'" />
      <div class="flex-1 min-w-0">
        <h5 class="text-xs sm:text-sm font-bold text-gray-800 truncate">${escapeHtml(product.name)}</h5>
        <div class="text-[11px] text-gray-500">${product.unit}</div>
        <div class="text-xs font-bold text-gray-900 mt-1">₹${product.price} × ${qty} = <span class="text-[#0C831F]">₹${total}</span></div>
      </div>
      <div class="flex-shrink-0">
        <div class="inline-flex items-center bg-[#0C831F] text-white rounded-lg shadow-sm px-1 py-0.5 text-xs font-bold">
          <button onclick="updateCartItem('${product.id}', -1)" class="w-6 h-6 flex items-center justify-center hover:bg-black/10 rounded">-</button>
          <span class="px-2 text-xs font-bold">${qty}</span>
          <button onclick="updateCartItem('${product.id}', 1)" class="w-6 h-6 flex items-center justify-center hover:bg-black/10 rounded">+</button>
        </div>
      </div>
    </div>
  `).join('');

  // Bill Summary
  drawerBill.innerHTML = `
    <div class="bg-gray-50 rounded-2xl p-4 border border-gray-100 text-xs sm:text-sm space-y-2">
      <div class="font-bold text-gray-900 border-b pb-2 mb-2 flex items-center justify-between">
        <span>Bill Summary</span>
        ${summary.savings > 0 ? `<span class="text-green-700 bg-green-100 px-2 py-0.5 rounded text-[11px]">Saved ₹${summary.savings}</span>` : ''}
      </div>
      <div class="flex justify-between text-gray-600">
        <span>Item Total (${summary.itemCount} items)</span>
        <span>₹${summary.subtotal}</span>
      </div>
      <div class="flex justify-between text-gray-600">
        <span class="flex items-center gap-1">
          Delivery Charge
          <span class="text-[10px] text-gray-400 cursor-help" title="Free on orders above ₹${summary.freeDeliveryThreshold}">ⓘ</span>
        </span>
        <span class="${summary.deliveryFee === 0 ? 'text-green-700 font-bold' : ''}">
          ${summary.deliveryFee === 0 ? 'FREE' : `₹${summary.deliveryFee}`}
        </span>
      </div>
      ${summary.tip > 0 ? `
        <div class="flex justify-between text-gray-600">
          <span>Delivery Partner Tip</span>
          <span>₹${summary.tip}</span>
        </div>
      ` : ''}
      <div class="border-t border-gray-200 pt-2.5 flex justify-between text-sm sm:text-base font-extrabold text-gray-900">
        <span>To Pay</span>
        <span class="text-[#0C831F]">₹${summary.grandTotal}</span>
      </div>
    </div>
  `;

  updateCheckoutButtonText();
}

// Drawer Open / Close
function toggleCartDrawer(open) {
  const drawer = document.getElementById('cart-drawer');
  const overlay = document.getElementById('drawer-overlay');
  const panel = document.getElementById('drawer-panel');

  if (!drawer || !overlay || !panel) return;

  if (open) {
    drawer.classList.remove('hidden');
    void drawer.offsetWidth;
    overlay.classList.remove('opacity-0');
    panel.classList.remove('translate-x-full');
    populateAddressFormInputs();
    renderCartDrawerContent(getCartSummary());
    if (typeof pullCloudCartAndRefresh === 'function') {
      pullCloudCartAndRefresh();
    }
  } else {
    overlay.classList.add('opacity-0');
    panel.classList.add('translate-x-full');
    setTimeout(() => {
      drawer.classList.add('hidden');
    }, 300);
  }
}

// Tips selection
function setTip(amount) {
  state.tipAmount = amount;
  
  const tipButtons = document.querySelectorAll('.js-tip-btn');
  tipButtons.forEach(btn => {
    const val = parseInt(btn.getAttribute('data-tip'), 10);
    if (val === amount) {
      btn.classList.add('bg-[#0C831F]', 'text-white', 'border-[#0C831F]');
      btn.classList.remove('bg-white', 'text-gray-700', 'border-gray-200');
    } else {
      btn.classList.remove('bg-[#0C831F]', 'text-white', 'border-[#0C831F]');
      btn.classList.add('bg-white', 'text-gray-700', 'border-gray-200');
    }
  });

  updateCartUI();
}

// Extract customer and address details from drawer
function extractAddressForm() {
  // If modern Blinkit/Zepto delivery address is already selected
  if (state.deliveryAddress && (state.deliveryAddress.flat || state.deliveryAddress.street)) {
    const da = state.deliveryAddress;
    const isFriend = !!(da.isFriendOrder || da.tag === 'Friend');
    const userPhone = state.currentUser?.phone ? String(state.currentUser.phone).replace(/\D/g, '').slice(-10) : '';
    const userName = state.currentUser?.name || 'Valued Customer';

    const recName = da.receiverName || userName;
    const recPhone = da.receiverPhone || userPhone;

    if (!recPhone) {
      if (typeof openLoginModal === 'function') openLoginModal();
      return null;
    }

    const payload = {
      name: recName,
      phone: recPhone,
      receiverName: recName,
      receiverPhone: recPhone,
      placedByName: da.placedByName || userName,
      placedByPhone: da.placedByPhone || userPhone,
      isFriendOrder: isFriend,
      tag: da.tag || 'Home',
      flat: da.flat || '',
      street: da.street || 'Store Area',
      landmark: da.landmark || '',
      pincode: da.pincode || '',
      lat: da.lat || null,
      lng: da.lng || null,
      distanceKm: da.distanceKm != null ? da.distanceKm : null,
      mapUrl: da.lat && da.lng ? `https://www.google.com/maps?q=${da.lat},${da.lng}` : '',
      instructions: da.instructions || 'Leave at door & ring bell'
    };

    if (typeof syncCustomerToCloud === 'function' && userPhone) {
      syncCustomerToCloud({ ...state.currentUser, ...payload });
    }
    return payload;
  }

  // Fallback if legacy input fields exist
  const nameInput = document.getElementById('addr-name');
  const phoneInput = document.getElementById('addr-phone');
  const flatInput = document.getElementById('addr-flat');
  const streetInput = document.getElementById('addr-street');
  const landmarkInput = document.getElementById('addr-landmark');
  const notesInput = document.getElementById('addr-notes');

  let customerName = nameInput ? nameInput.value.trim() : '';
  let customerPhone = phoneInput ? phoneInput.value.trim().replace(/\D/g, '').slice(-10) : '';
  let flat = flatInput ? flatInput.value.trim() : '';
  let street = streetInput ? streetInput.value.trim() : '';
  let landmark = landmarkInput ? landmarkInput.value.trim() : '';
  let notes = notesInput ? notesInput.value.trim() : '';

  const fallback = normalizeCustomerData(state.deliveryAddress) || normalizeCustomerData(state.currentUser);
  if (!customerName && fallback?.name) customerName = fallback.name;
  if (!customerPhone && fallback?.phone) customerPhone = fallback.phone;
  if (!flat && fallback?.flat) flat = fallback.flat;
  if (!street && fallback?.street) street = fallback.street;
  if (!landmark && fallback?.landmark) landmark = fallback.landmark;
  if (!notes && fallback?.instructions) notes = fallback.instructions;

  if (!customerPhone && state.currentUser?.phone) {
    customerPhone = String(state.currentUser.phone).replace(/\D/g, '').slice(-10);
  }
  if (!flat && state.currentUser) {
    const normUser = normalizeCustomerData(state.currentUser);
    if (normUser?.flat) flat = normUser.flat;
    if (!street && normUser?.street) street = normUser.street;
    if (!customerName && normUser?.name) customerName = normUser.name;
  }

  if (!customerPhone || !flat) {
    if (typeof openAddressPickerModal === 'function') {
      openAddressPickerModal();
    } else {
      alert("Please select or enter your delivery address!");
    }
    return null;
  }

  state.deliveryAddress = {
    name: customerName || 'Valued Customer',
    phone: customerPhone,
    receiverName: customerName || 'Valued Customer',
    receiverPhone: customerPhone,
    placedByName: customerName || 'Valued Customer',
    placedByPhone: customerPhone,
    isFriendOrder: false,
    tag: 'Home',
    flat,
    street: street || 'Main Road',
    landmark,
    pincode: '',
    gpsCoords: state.userGpsCoords || null,
    instructions: notes || 'Leave at door & ring bell'
  };
  localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress));

  if (typeof syncCustomerToCloud === 'function') {
    syncCustomerToCloud(state.deliveryAddress);
  }

  return state.deliveryAddress;
}

// Unified Checkout Handler: Routes to Direct UPI QR / Cash on Delivery (COD)
async function handleUnifiedCheckout() {
  if (window.__checkoutInFlight) return;

  const summary = getCartSummary();
  if (summary.itemCount === 0) {
    alert("Your cart is empty! Please add some grocery items first.");
    return;
  }

  // Check login
  if (!state.currentUser) {
    openLoginModal();
    return;
  }

  // Check address presence
  if (!state.deliveryAddress || (!state.deliveryAddress.flat && !state.deliveryAddress.street)) {
    openAddressPickerModal();
    return;
  }

  // Strict 5 km Outlet Delivery Boundary Enforcement
  const zoneCheck = validateDeliveryZone();
  if (!zoneCheck.isWithin) {
    alert(`🚫 Delivery Restricted Outside 5 KM Boundary!\n\n${zoneCheck.message}\n\nPlease choose an address within 5.0 km of our dark store.`);
    openAddressPickerModal();
    return;
  }

  const customer = extractAddressForm();
  if (!customer) return;

  window.__checkoutInFlight = true;
  let orderId = '';
  try {
    if (typeof generateSequentialOrderId === 'function') {
      orderId = await Promise.race([
        generateSequentialOrderId(),
        new Promise(resolve => setTimeout(() => resolve(''), 2500))
      ]);
    }
    if (!orderId) {
      let localSeq = parseInt(localStorage.getItem('rasoee_last_order_seq') || '0', 10) || 0;
      localSeq += 1;
      try { localStorage.setItem('rasoee_last_order_seq', String(localSeq)); } catch (e) {}
      orderId = `RF-${localSeq}`;
    }

    // Default & Primary: Cash / UPI on Delivery
    await processOrderCompletion(orderId, summary, customer, {
      method: 'Cash / UPI on Delivery',
      status: 'Pay at Doorstep (Cash or UPI)',
      paymentId: 'COD-' + orderId
    });
  } finally {
    window.__checkoutInFlight = false;
  }
}

// 1. Direct Instant UPI (0% Fee) QR & App Intent
function initiateDirectUpiPayment(orderId, summary, customer) {
  const upiId = state.config.payment?.upiId || 'Rasoeefresh@upi';
  const upiName = encodeURIComponent(state.config.storeName || 'Rasoee Fresh Supermarket');
  const amount = summary.grandTotal.toFixed(2);
  const note = encodeURIComponent(`Order ${orderId} Rasoee Fresh`);

  // Standard UPI URI
  const upiUri = `upi://pay?pa=${upiId}&pn=${upiName}&am=${amount}&cu=INR&tn=${note}`;
  
  state.pendingUpiOrder = { orderId, summary, customer, upiUri, amount };

  // Update UPI Modal DOM
  const modal = document.getElementById('upi-qr-modal');
  const amountEl = document.getElementById('upi-modal-amount');
  const orderIdEl = document.getElementById('upi-modal-orderid');
  const vpaEl = document.getElementById('upi-modal-vpa');
  const qrImg = document.getElementById('upi-modal-qr-img');
  const gpayBtn = document.getElementById('btn-upi-gpay');
  const phonepeBtn = document.getElementById('btn-upi-phonepe');
  const paytmBtn = document.getElementById('btn-upi-paytm');

  if (amountEl) amountEl.textContent = `₹${summary.grandTotal}`;
  if (orderIdEl) orderIdEl.textContent = `#${orderId}`;
  if (vpaEl) vpaEl.textContent = upiId;

  // Generate dynamic QR Code image via standard API
  if (qrImg) {
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(upiUri)}`;
  }

  // Set direct deep links for mobile devices
  if (gpayBtn) gpayBtn.href = upiUri;
  if (phonepeBtn) phonepeBtn.href = upiUri;
  if (paytmBtn) paytmBtn.href = upiUri;

  if (modal) modal.classList.remove('hidden');
}

function closeUpiQrModal() {
  const modal = document.getElementById('upi-qr-modal');
  if (modal) modal.classList.add('hidden');
}

function confirmUpiPaymentCompleted() {
  if (!state.pendingUpiOrder) return;
  const refInput = document.getElementById('upi-utr-input');
  const errEl = document.getElementById('upi-utr-error');
  const utr = refInput ? refInput.value.trim().replace(/\s+/g, '') : '';

  // Mandatory 12-Digit Indian UPI Reference / UTR validation
  if (!utr || utr.length < 12) {
    if (errEl) {
      errEl.textContent = '⚠️ Payment confirmation required! Please enter the valid 12-digit UPI Reference / UTR Number from Google Pay / PhonePe / Paytm.';
      errEl.classList.remove('hidden');
    } else {
      alert('⚠️ Payment confirmation required!\nPlease enter the 12-digit UPI Reference / UTR Number from Google Pay / PhonePe / Paytm before submitting your order.');
    }
    if (refInput) {
      refInput.focus();
      refInput.classList.add('border-rose-500', 'bg-rose-50');
    }
    return;
  }

  if (errEl) errEl.classList.add('hidden');
  if (refInput) refInput.classList.remove('border-rose-500', 'bg-rose-50');

  const { orderId, summary, customer } = state.pendingUpiOrder;
  closeUpiQrModal();

  processOrderCompletion(orderId, summary, customer, {
    method: 'Direct UPI (QR Payment)',
    status: 'PAID VIA UPI (UTR: ' + utr + ')',
    paymentId: utr,
    utr: utr,
    paidAt: new Date().toISOString()
  });
}

// 3. Process Completed Order & Send to WhatsApp
async function processOrderCompletion(orderId, summary, customer, paymentDetails) {
  const dateStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const cfg = typeof getStoreConfig === 'function' ? getStoreConfig() : (state.config || {});
  const storeName = cfg.storeName || 'Rasoee Fresh Supermarket';

  const transactionIdLine = paymentDetails.paymentId ? `• Transaction/Ref ID: \`${paymentDetails.paymentId}\`\n` : '';
  let customerBlock = '';
  if (customer.isFriendOrder) {
    customerBlock = `• 🎁 *ORDER TYPE: DELIVER TO FRIEND*\n` +
      `• Deliver To (Recipient): *${customer.receiverName || customer.name}*\n` +
      `• Recipient Phone: *${customer.receiverPhone || customer.phone}* (📞 Call on Arrival)\n` +
      `• Placed By: ${customer.placedByName || 'Customer'} (${customer.placedByPhone || ''})`;
  } else {
    customerBlock = `• Customer Name: *${customer.name}*` + (customer.phone ? `\n• Phone: *${customer.phone}*` : '');
  }

  const addressText = `${customer.flat ? customer.flat + ', ' : ''}${customer.street ? customer.street : 'Store Area'}`;
  const landmarkLine = customer.landmark ? `• Landmark: ${customer.landmark}\n` : '';
  const distanceLine = customer.distanceKm != null ? `• Distance: *${customer.distanceKm} km from dark store* (Inside 5 km zone)\n` : '';
  const instructionsLine = customer.instructions ? `• Instructions: ${customer.instructions}\n` : '';

  const itemsList = summary.items.map((item, idx) =>
    `${idx + 1}. *${item.product.name}* (${item.product.unit})\n    Qty: ${item.qty} × ₹${item.product.price} = *₹${item.total}*`
  ).join('\n');

  const deliveryFeeText = summary.deliveryFee === 0 ? 'FREE' : '₹' + summary.deliveryFee;
  const tipLine = summary.tip > 0 ? `• Rider Tip: ₹${summary.tip}\n` : '';
  const savingsLine = summary.savings > 0 ? `• You Saved: ₹${summary.savings} 🎉\n` : '';

  let message = '';
  if (typeof renderWhatsAppTemplate === 'function') {
    message = renderWhatsAppTemplate('orderConfirmation', {
      storeName,
      orderId,
      time: dateStr,
      paymentStatus: paymentDetails.status,
      paymentMethod: paymentDetails.method,
      transactionIdLine,
      customerBlock,
      addressType: customer.tag || 'Home',
      address: addressText,
      landmarkLine,
      distanceLine,
      instructionsLine,
      itemsList,
      subtotal: summary.subtotal,
      deliveryFee: deliveryFeeText,
      tipLine,
      savingsLine,
      grandTotal: summary.grandTotal
    }, cfg);
  } else {
    message = `🛒 *NEW ORDER: ${storeName}*\n━━━━━━━━━━━━━━━━━━━━━\n🔖 *Order ID:* #${orderId}\n⏰ *Time:* ${dateStr}\n\n💳 *PAYMENT DETAILS:*\n• Status: *${paymentDetails.status}*\n• Method: ${paymentDetails.method}\n${transactionIdLine}\n📍 *DELIVERY & CONTACT DETAILS:*\n${customerBlock}\n• Address Type: *${customer.tag || 'Home'}*\n• Address: ${addressText}\n${landmarkLine}${distanceLine}${instructionsLine}\n🛍️ *ITEMS ORDERED:*\n${itemsList}\n\n━━━━━━━━━━━━━━━━━━━━━\n💰 *BILL SUMMARY:*\n• Items Subtotal: ₹${summary.subtotal}\n• Delivery Fee: ${deliveryFeeText}\n${tipLine}${savingsLine}━━━━━━━━━━━━━━━━━━━━━\n✨ *GRAND TOTAL: ₹${summary.grandTotal}*\n━━━━━━━━━━━━━━━━━━━━━\n\n⚡ *Please confirm this order and dispatch from dark store.* Thank you!`;
  }

  // Create order tracking record
  const orderRecord = {
    id: orderId,
    timestamp: new Date().toISOString(),
    customer: customer,
    items: summary.items,
    subtotal: summary.subtotal,
    deliveryFee: summary.deliveryFee || 0,
    tip: summary.tip || 0,
    total: summary.grandTotal,
    payment: paymentDetails,
    status: paymentDetails.status.includes('PAID') ? 'Paid & Confirmed' : 'Confirmed (COD)'
  };

  saveRecentOrder(orderRecord, { skipCloudSync: true });
  state.currentTrackingOrder = orderRecord;

  // Ensure cloud order upload completes (up to 2.5s wait) before switching app to WhatsApp on mobile
  if (typeof syncOrderToCloud === 'function') {
    try {
      await Promise.race([
        syncOrderToCloud(orderRecord),
        new Promise(resolve => setTimeout(resolve, 2500))
      ]);
    } catch (e) {}
  }

  // Clear cart and close drawer
  state.cart = {};
  localStorage.removeItem('Rasoee_cart');
  if (customer && customer.phone && typeof syncCartToCloud === 'function') {
    syncCartToCloud(customer.phone, {});
  }
  refreshAllCartButtons();
  updateCartUI();
  toggleCartDrawer(false);

  // Target WhatsApp URL
  const waNumber = String(cfg.whatsappNumber || state.config.whatsappNumber || '919876543210').replace(/\D/g, '');
  const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;

  // Open WhatsApp in new tab / app
  window.open(waUrl, '_blank');

  // Launch live tracking modal
  showLiveTrackingModal(orderRecord);
}

// WhatsApp Customer Support Quick Actions
function openWhatsAppChat(customMessage = '') {
  const cfg = typeof getStoreConfig === 'function' ? getStoreConfig() : (state.config || {});
  const waNumber = String(cfg.whatsappNumber || '919876543210').replace(/\D/g, '');
  const defaultMsg = customMessage || (typeof renderWhatsAppTemplate === 'function'
    ? renderWhatsAppTemplate('generalSupport', { storeName: cfg.storeName || 'Rasoee Fresh Supermarket' }, cfg)
    : `Hello Rasoee Fresh Supermarket team, I need help with grocery ordering/delivery.`);
  const url = `https://wa.me/${waNumber}?text=${encodeURIComponent(defaultMsg)}`;
  window.open(url, '_blank');
}

function openPhotoOrderWhatsApp() {
  const cfg = typeof getStoreConfig === 'function' ? getStoreConfig() : (state.config || {});
  const waNumber = String(cfg.whatsappNumber || '919876543210').replace(/\D/g, '');
  const msg = typeof renderWhatsAppTemplate === 'function'
    ? renderWhatsAppTemplate('photoOrder', { storeName: cfg.storeName || 'Rasoee Fresh Supermarket' }, cfg)
    : `Hi Rasoee Fresh! I am sending a photo/text list of groceries I want to order for home delivery. Please check and reply with bill and delivery ETA!`;
  const url = `https://wa.me/${waNumber}?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank');
}

// ================= CUSTOMER AUTHENTICATION & PROFILE LOGIC =================
function updateHeaderUserUI() {
  const headerBtn = document.getElementById('header-user-btn');
  const avatarEl = document.getElementById('header-user-avatar');
  const nameEl = document.getElementById('header-user-name');
  const mobileLabelEl = document.getElementById('mobile-bottom-user-label');

  if (state.currentUser) {
    const firstName = state.currentUser.name ? state.currentUser.name.split(' ')[0] : 'Account';
    if (nameEl) nameEl.textContent = firstName;
    if (avatarEl) avatarEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500 inline-block mr-0.5 animate-pulse"></span>👤`;
    if (headerBtn) {
      headerBtn.classList.remove('bg-gray-100', 'text-gray-800');
      headerBtn.classList.add('bg-green-50', 'text-blinkit-green', 'border', 'border-green-300');
    }
    if (mobileLabelEl) mobileLabelEl.textContent = firstName;
    populateAddressFormInputs(state.currentUser);
  } else {
    if (nameEl) nameEl.textContent = 'Login';
    if (avatarEl) avatarEl.textContent = '👤';
    if (headerBtn) {
      headerBtn.classList.remove('bg-green-50', 'text-blinkit-green', 'border', 'border-green-300');
      headerBtn.classList.add('bg-gray-100', 'text-gray-800');
    }
    if (mobileLabelEl) mobileLabelEl.textContent = 'Login';
  }
}

function handleHeaderUserClick() {
  if (state.currentUser) {
    openAccountDrawer();
  } else {
    openLoginModal();
  }
}

// In-App Customer Login Modal Controls
let modalActivePhone = '';
let modalOtpTimer = null;
let modalGeneratedOtp = '1234';
let currentSelectedAddressTag = 'Home';

function openLoginModal() {
  const modal = document.getElementById('customer-login-modal');
  if (!modal) {
    window.location.href = 'login.html';
    return;
  }
  // Reset steps
  document.getElementById('modal-login-step-phone')?.classList.remove('hidden');
  document.getElementById('modal-login-step-otp')?.classList.add('hidden');
  document.getElementById('modal-login-step-profile')?.classList.add('hidden');
  
  const phoneInput = document.getElementById('modal-login-phone');
  if (phoneInput) {
    phoneInput.value = '';
    setTimeout(() => phoneInput.focus(), 150);
  }
  modal.classList.remove('hidden');
}

function closeLoginModal() {
  const modal = document.getElementById('customer-login-modal');
  if (modal) modal.classList.add('hidden');
  if (modalOtpTimer) {
    clearInterval(modalOtpTimer);
    modalOtpTimer = null;
  }
}

function backToModalPhoneStep() {
  document.getElementById('modal-login-step-otp')?.classList.add('hidden');
  document.getElementById('modal-login-step-profile')?.classList.add('hidden');
  document.getElementById('modal-login-step-phone')?.classList.remove('hidden');
  const phoneInput = document.getElementById('modal-login-phone');
  if (phoneInput) phoneInput.focus();
}

function startModalOtpTimer(duration = 30) {
  if (modalOtpTimer) clearInterval(modalOtpTimer);
  let left = duration;
  const countEl = document.getElementById('modal-otp-countdown');
  const timerText = document.getElementById('modal-otp-timer-text');
  const resendBtn = document.getElementById('modal-btn-resend-otp');

  if (timerText) timerText.classList.remove('hidden');
  if (resendBtn) resendBtn.classList.add('hidden');
  if (countEl) countEl.textContent = left;

  modalOtpTimer = setInterval(() => {
    left--;
    if (countEl) countEl.textContent = left;
    if (left <= 0) {
      clearInterval(modalOtpTimer);
      modalOtpTimer = null;
      if (timerText) timerText.classList.add('hidden');
      if (resendBtn) resendBtn.classList.remove('hidden');
    }
  }, 1000);
}

async function handleModalSendOtp() {
  const input = document.getElementById('modal-login-phone');
  const raw = input ? input.value.trim() : '';
  const phone = raw.replace(/\D/g, '').slice(-10);
  if (phone.length !== 10) {
    alert("Please enter a valid 10-digit mobile number.");
    input?.focus();
    return;
  }
  modalActivePhone = phone;
  window.__prefetchedCloudCustomer = null;

  // 1. Immediately check local registry / order records for instant pre-fill
  if (typeof findCustomerLocally === 'function') {
    const local = findCustomerLocally(phone);
    if (local) window.__prefetchedCloudCustomer = local;
  }

  // 2. Pre-fetch customer profile from Cloud RTDB in background while OTP is entered
  if (typeof fetchCustomerFromCloud === 'function') {
    fetchCustomerFromCloud(phone).then(cust => {
      if (cust) window.__prefetchedCloudCustomer = { ...(window.__prefetchedCloudCustomer || {}), ...cust };
    }).catch(() => {});
  }
  const errEl = document.getElementById('modal-otp-error');
  if (errEl) {
    errEl.classList.add('hidden');
    errEl.textContent = '';
  }

  // Trigger Realtime SMS via window.SmsService
  let sendResult = null;
  if (window.SmsService && typeof window.SmsService.sendRealtimeOtp === 'function') {
    sendResult = await window.SmsService.sendRealtimeOtp(phone);
    modalGeneratedOtp = sendResult.otp || '123456';
  } else {
    modalGeneratedOtp = '123456';
  }

  const disp = document.getElementById('modal-otp-phone-display');
  if (disp) disp.textContent = `+91 ${phone}`;

  const hint = document.getElementById('modal-otp-code-hint');
  if (hint) hint.textContent = modalGeneratedOtp;

  // Update status badge if available
  const statusBadge = document.getElementById('modal-sms-live-status');
  if (statusBadge && sendResult) {
    statusBadge.innerHTML = `
      <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span> <span>${sendResult.carrierDispatched ? 'Realtime SMS Dispatched via Carrier' : 'Realtime OTP Generated & Ready'}</span></span>
      <span class="text-[9px] bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded font-bold uppercase">${sendResult.provider || 'Carrier SMS'}</span>
    `;
  }

  document.getElementById('modal-login-step-phone')?.classList.add('hidden');
  document.getElementById('modal-login-step-otp')?.classList.remove('hidden');

  // Clear and focus OTP
  const otpInputs = document.querySelectorAll('.modal-otp-digit');
  otpInputs.forEach(i => i.value = '');
  if (otpInputs[0]) otpInputs[0].focus();

  startModalOtpTimer(30);
}

async function handleModalResendOtp() {
  const errEl = document.getElementById('modal-otp-error');
  if (errEl) {
    errEl.classList.add('hidden');
    errEl.textContent = '';
  }

  let sendResult = null;
  if (window.SmsService && typeof window.SmsService.sendRealtimeOtp === 'function') {
    sendResult = await window.SmsService.sendRealtimeOtp(modalActivePhone);
    modalGeneratedOtp = sendResult.otp || '123456';
  } else {
    modalGeneratedOtp = '123456';
  }

  const hint = document.getElementById('modal-otp-code-hint');
  if (hint) hint.textContent = modalGeneratedOtp;

  startModalOtpTimer(30);
  autoFillModalOtp();
}

function autoFillModalOtp() {
  const otpInputs = document.querySelectorAll('.modal-otp-digit');
  const digits = (modalGeneratedOtp || '123456').split('');
  otpInputs.forEach((inp, idx) => {
    inp.value = digits[idx] || '';
  });
  if (otpInputs.length > 0) {
    otpInputs[otpInputs.length - 1].focus();
  }
}

async function handleModalVerifyOtp() {
  const otpInputs = document.querySelectorAll('.modal-otp-digit');
  let code = '';
  otpInputs.forEach(i => code += i.value);

  const errEl = document.getElementById('modal-otp-error');
  if (errEl) {
    errEl.classList.add('hidden');
    errEl.textContent = '';
  }

  if (code.length < 4) {
    if (errEl) {
      errEl.textContent = "Please enter the verification code.";
      errEl.classList.remove('hidden');
    } else {
      alert("Please enter the verification code.");
    }
    return;
  }

  // Realtime OTP Verification via SmsService
  if (window.SmsService && typeof window.SmsService.verifyRealtimeOtp === 'function') {
    const verifyRes = await window.SmsService.verifyRealtimeOtp(code, modalActivePhone);
    if (!verifyRes.success) {
      if (errEl) {
        errEl.textContent = verifyRes.error || "Incorrect verification code. Please try again.";
        errEl.classList.remove('hidden');
      } else {
        alert(verifyRes.error || "Incorrect verification code.");
      }
      return;
    }
  } else {
    if (code !== '1234' && code !== '123456' && code !== modalGeneratedOtp) {
      if (errEl) {
        errEl.textContent = "Incorrect verification code. Please try again.";
        errEl.classList.remove('hidden');
      } else {
        alert("Incorrect verification code.");
      }
      return;
    }
  }

  const cleanPhone = String(modalActivePhone || '').replace(/\D/g, '').slice(-10);

  // 1. Check local customer registries and past orders
  let existing = typeof findCustomerLocally === 'function' ? findCustomerLocally(cleanPhone) : null;
  if (!existing) {
    let users = [];
    try { users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]'); } catch (e) {}
    existing = users.find(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone);
  }

  // 2. Merge with prefetched cloud customer or fetch from Cloud RTDB
  const cloudData = window.__prefetchedCloudCustomer || (typeof fetchCustomerFromCloud === 'function' ? await fetchCustomerFromCloud(cleanPhone) : null);
  if (cloudData && (cloudData.name || cloudData.flat || cloudData.address)) {
    const normalized = normalizeCustomerData(cloudData);
    if (normalized) {
      existing = { ...(existing || {}), ...normalized };
      let users = [];
      try { users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]'); } catch (e) {}
      const idx = users.findIndex(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone);
      if (idx >= 0) users[idx] = existing;
      else users.push(existing);
      localStorage.setItem('Rasoee_users', JSON.stringify(users));
    }
  }

  // 3. If user exists and has a name or flat address, log them in immediately without prompting again!
  if (existing && (existing.name || existing.flat || (existing.address && (existing.address.flat || existing.address.street)))) {
    setCustomerSession(existing);
    closeLoginModal();
    alert(`Welcome back, ${existing.name || 'Valued Customer'}! 🎉`);
    return;
  } else {
    // New customer: ask for Name & Delivery Flat
    document.getElementById('modal-login-step-otp')?.classList.add('hidden');
    document.getElementById('modal-login-step-profile')?.classList.remove('hidden');
    const nameInp = document.getElementById('modal-profile-name');
    if (nameInp) nameInp.focus();
  }
}

function handleModalSaveProfile() {
  const name = document.getElementById('modal-profile-name')?.value.trim();
  if (!name) {
    alert("Please enter your name to start shopping.");
    document.getElementById('modal-profile-name')?.focus();
    return;
  }
  const cleanPhone = String(modalActivePhone || '').replace(/\D/g, '').slice(-10);

  const newUser = normalizeCustomerData({
    id: 'usr_' + Date.now().toString().slice(-6),
    name: name,
    phone: cleanPhone,
    flat: '',
    street: '',
    landmark: '',
    instructions: 'Leave at door & ring bell',
    savedAddresses: [],
    createdAt: new Date().toISOString(),
    orderCount: 0
  });

  let users = [];
  try {
    users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
  } catch (e) {
    users = [];
  }
  const idx = users.findIndex(u => u.phone === cleanPhone);
  if (idx >= 0) users[idx] = { ...users[idx], ...newUser };
  else users.push(newUser);
  localStorage.setItem('Rasoee_users', JSON.stringify(users));

  // Permanently sync customer to Cloud RTDB by mobile number
  if (typeof syncCustomerToCloud === 'function') {
    syncCustomerToCloud(newUser);
  }

  setCustomerSession(newUser);
  closeLoginModal();
  alert(`Welcome to ${state.config?.storeName || 'Rasoee Fresh Supermarket'}, ${newUser.name}! 🛒`);
}

function quickModalLogin(name, phone, flat) {
  const defaultCity = (typeof getStoreConfig === 'function' ? (getStoreConfig().city || '') : '');
  const user = normalizeCustomerData({
    id: 'usr_' + phone.slice(-4),
    name: name,
    phone: phone,
    flat: flat,
    street: '',
    landmark: '',
    instructions: 'Leave at door & ring bell',
    address: { flat: flat, street: '', landmark: '', city: defaultCity, tag: 'Home' },
    savedAddresses: [{ type: 'Home', flat: flat, street: '', landmark: '', city: defaultCity, isDefault: true }],
    createdAt: new Date().toISOString(),
    orderCount: 0
  });

  let users = [];
  try {
    users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
  } catch (e) {
    users = [];
  }
  const idx = users.findIndex(u => u.phone === phone);
  if (idx >= 0) users[idx] = user;
  else users.push(user);
  localStorage.setItem('Rasoee_users', JSON.stringify(users));

  setCustomerSession(user);
  closeLoginModal();
}

function setCustomerSession(user) {
  const normalized = normalizeCustomerData(user);
  if (!normalized) return;

  state.currentUser = normalized;
  localStorage.setItem('Rasoee_current_user', JSON.stringify(normalized));

  // Blinkit/Zepto multiple address support: select default or first saved address
  if (Array.isArray(normalized.savedAddresses) && normalized.savedAddresses.length > 0) {
    const active = normalized.savedAddresses.find(a => a.isDefault) || normalized.savedAddresses[0];
    state.deliveryAddress = { ...active };
    state.selectedAddressId = active.id;
  } else if (normalized.flat || normalized.street) {
    state.deliveryAddress = {
      name: normalized.name || '',
      phone: normalized.phone || '',
      flat: normalized.flat || '',
      street: normalized.street || '',
      landmark: normalized.landmark || '',
      instructions: normalized.instructions || 'Leave at door & ring bell'
    };
    state.selectedAddressId = null;
  } else {
    state.deliveryAddress = null;
    state.selectedAddressId = null;
  }

  if (state.deliveryAddress) {
    localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress));
  } else {
    localStorage.removeItem('Rasoee_address');
  }

  // Update in Rasoee_users directory with clean 10-digit phone deduplication
  let users = [];
  try { users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]'); } catch (e) {}
  const cleanPh = String(normalized.phone || '').replace(/\D/g, '').slice(-10);
  const idx = users.findIndex(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === cleanPh);
  if (idx >= 0) {
    users[idx] = { ...users[idx], ...normalized, phone: cleanPh };
  } else {
    users.push({ ...normalized, phone: cleanPh });
  }
  if (typeof deduplicateUsers === 'function') {
    users = deduplicateUsers(users);
  }
  localStorage.setItem('Rasoee_users', JSON.stringify(users));

  // Auto-populate cart drawer delivery fields immediately
  populateAddressFormInputs(normalized);
  renderSelectedAddressInDrawer();
  updateCheckoutButtonText();

  updateHeaderUserUI();
  populateCustomerSettingsForm();

  // Push to cloud sync
  if (typeof syncCustomerToCloud === 'function') {
    syncCustomerToCloud(normalized);
  }

  // Cross-device cart sync: pull cloud cart and merge
  if (normalized.phone && typeof fetchCartFromCloud === 'function') {
    fetchCartFromCloud(normalized.phone).then(cloudCart => {
      if (cloudCart && typeof cloudCart === 'object') {
        const localCart = state.cart || {};
        const merged = { ...cloudCart };
        for (const [k, v] of Object.entries(localCart)) {
          merged[k] = Math.max(merged[k] || 0, v);
        }
        state.cart = merged;
        localStorage.setItem('Rasoee_cart', JSON.stringify(state.cart));
        refreshAllCartButtons();
        updateCartUI();
        syncCartToCloud(normalized.phone, state.cart);
      }
    }).catch(() => {});
  }
}

function logoutCustomer() {
  if (confirm("Are you sure you want to log out?")) {
    state.currentUser = null;
    localStorage.removeItem('Rasoee_current_user');
    updateHeaderUserUI();
    closeAccountDrawer();
  }
}

// Customer phone resolver and order matcher
function getActiveCustomerPhone() {
  const p1 = state.currentUser?.phone;
  const p2 = state.deliveryAddress?.phone;
  const p3 = state.deliveryAddress?.receiverPhone;
  const raw = p1 || p2 || p3 || '';
  return String(raw).replace(/\D/g, '').slice(-10);
}

function isOrderForCustomer(order, targetPhone) {
  if (!targetPhone) return true;
  const p1 = String(order.customer?.phone || '').replace(/\D/g, '').slice(-10);
  const p2 = String(order.customer?.receiverPhone || '').replace(/\D/g, '').slice(-10);
  const p3 = String(order.customer?.placedByPhone || '').replace(/\D/g, '').slice(-10);
  return p1 === targetPhone || p2 === targetPhone || p3 === targetPhone;
}

// ================= MY ACCOUNT & CUSTOMER SETTINGS DRAWER =================
function openAccountDrawer() {
  const drawer = document.getElementById('account-drawer');
  const overlay = document.getElementById('account-drawer-overlay');
  const panel = document.getElementById('account-drawer-panel');
  if (!drawer || !overlay || !panel) return;

  const userPhone = getActiveCustomerPhone();

  // Fill user details in header
  const nameEl = document.getElementById('account-user-name');
  const phoneEl = document.getElementById('account-user-phone');
  const emailEl = document.getElementById('account-user-email');
  const summaryEl = document.getElementById('account-profile-summary');
  const addrEl = document.getElementById('account-user-address');

  if (state.currentUser && state.currentUser.phone) {
    if (nameEl) nameEl.textContent = state.currentUser.name || 'Valued Customer';
    if (phoneEl) phoneEl.textContent = `+91 ${state.currentUser.phone}`;
    if (emailEl) {
      if (state.currentUser.email) {
        emailEl.textContent = `✉️ ${state.currentUser.email}`;
        emailEl.classList.remove('hidden');
      } else {
        emailEl.textContent = '';
        emailEl.classList.add('hidden');
      }
    }
    if (summaryEl) {
      summaryEl.textContent = state.currentUser.email
        ? `${state.currentUser.name || ''} • ${state.currentUser.email}`
        : `${state.currentUser.name || 'Add email ID'} • +91 ${state.currentUser.phone}`;
    }
    if (addrEl && state.currentUser.address) {
      addrEl.textContent = `${state.currentUser.address.flat || ''}, ${state.currentUser.address.street || ''}`;
    }
  } else if (state.deliveryAddress && state.deliveryAddress.phone) {
    if (nameEl) nameEl.textContent = state.deliveryAddress.name || 'Customer Account';
    if (phoneEl) phoneEl.textContent = `+91 ${state.deliveryAddress.phone}`;
    if (emailEl) emailEl.classList.add('hidden');
    if (addrEl && state.deliveryAddress.flat) {
      addrEl.textContent = `${state.deliveryAddress.flat}, ${state.deliveryAddress.street || ''}`;
    }
  } else {
    if (nameEl) nameEl.textContent = 'Welcome Guest';
    if (phoneEl) phoneEl.textContent = 'Tap to log in or add address';
    if (emailEl) emailEl.classList.add('hidden');
    if (addrEl) addrEl.textContent = 'No delivery address selected';
  }

  // Update order count badge
  let allOrders = [];
  try {
    allOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
  } catch (e) {
    allOrders = [];
  }
  const userOrders = userPhone 
    ? allOrders.filter(o => isOrderForCustomer(o, userPhone))
    : allOrders;
  const badgeEl = document.getElementById('account-tab-order-badge');
  if (badgeEl) badgeEl.textContent = userOrders.length;

  renderAccountOrders();
  populateCustomerSettingsForm();

  // Multi-device Cloud RTDB live sync: pulls all repeated orders placed from any device
  if (typeof syncPendingOrdersToCloud === 'function') {
    syncPendingOrdersToCloud().catch(() => {});
  }
  if (typeof fetchOrdersFromCloud === 'function') {
    fetchOrdersFromCloud().then(cloudOrders => {
      if (Array.isArray(cloudOrders) && cloudOrders.length > 0) {
        let localOrders = [];
        try { localOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]'); } catch (e) {}
        const orderMap = new Map();
        localOrders.forEach(o => { if (o && o.id) orderMap.set(o.id, o); });
        cloudOrders.forEach(co => {
          if (co && co.id) {
            const ex = orderMap.get(co.id);
            if (!ex || (co.updatedAt || co.timestamp || '') >= (ex.updatedAt || ex.timestamp || '')) {
              orderMap.set(co.id, co);
            }
          }
        });
        const merged = Array.from(orderMap.values()).sort((a, b) => {
          const tA = Date.parse(a.timestamp || a.createdAt || 0) || 0;
          const tB = Date.parse(b.timestamp || b.createdAt || 0) || 0;
          return tB - tA;
        });
        localStorage.setItem('Rasoee_orders', JSON.stringify(merged));
        renderAccountOrders();
        const activeBadge = document.getElementById('account-tab-order-badge');
        if (activeBadge) {
          const uOrders = userPhone ? merged.filter(o => isOrderForCustomer(o, userPhone)) : merged;
          activeBadge.textContent = uOrders.length;
        }
      }
    }).catch(() => {});
  }

  drawer.classList.remove('hidden');
  void drawer.offsetWidth;
  overlay.classList.remove('opacity-0');
  panel.classList.remove('translate-x-full');
}

function closeAccountDrawer() {
  const drawer = document.getElementById('account-drawer');
  const overlay = document.getElementById('account-drawer-overlay');
  const panel = document.getElementById('account-drawer-panel');
  if (!drawer || !overlay || !panel) return;

  overlay.classList.add('opacity-0');
  panel.classList.add('translate-x-full');
  setTimeout(() => {
    drawer.classList.add('hidden');
  }, 300);
}

function openEditProfileModal() {
  const modal = document.getElementById('edit-profile-modal');
  if (!modal) return;
  const user = state.currentUser || {};
  const addr = state.deliveryAddress || {};

  const nameEl = document.getElementById('edit-prof-name');
  const phoneEl = document.getElementById('edit-prof-phone');
  const emailEl = document.getElementById('edit-prof-email');

  const rawPhone = String(user.phone || addr.phone || '').replace(/\D/g, '').slice(-10);
  if (nameEl) nameEl.value = (user.name && user.name !== 'Valued Customer') ? user.name : (addr.name || user.name || '');
  if (phoneEl) phoneEl.value = rawPhone;
  if (emailEl) emailEl.value = user.email || '';

  modal.classList.remove('hidden');
  setTimeout(() => nameEl?.focus(), 80);
}

function closeEditProfileModal() {
  const modal = document.getElementById('edit-profile-modal');
  if (modal) modal.classList.add('hidden');
}

async function saveCustomerEditProfile(event) {
  if (event) event.preventDefault();
  const nameEl = document.getElementById('edit-prof-name');
  const phoneEl = document.getElementById('edit-prof-phone');
  const emailEl = document.getElementById('edit-prof-email');
  const saveBtn = document.getElementById('btn-save-edit-profile');

  const newName = (nameEl?.value || '').trim();
  const newPhone = String(phoneEl?.value || '').replace(/\D/g, '').slice(-10);
  const newEmail = (emailEl?.value || '').trim();

  if (!newName) {
    alert("Please enter your full name.");
    nameEl?.focus();
    return;
  }
  if (newPhone.length !== 10) {
    alert("Please enter a valid 10-digit contact number.");
    phoneEl?.focus();
    return;
  }
  if (newEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    alert("Please enter a valid email address.");
    emailEl?.focus();
    return;
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = '⏳ Saving...';
  }

  const oldPhone = String(state.currentUser?.phone || '').replace(/\D/g, '').slice(-10);
  const baseUser = state.currentUser || {};

  const updatedUser = {
    ...baseUser,
    id: 'usr_' + newPhone,
    name: newName,
    phone: newPhone,
    email: newEmail,
    updatedAt: new Date().toISOString()
  };

  // Sync name/phone on default delivery address if it belongs to self (not Friend order)
  if (state.deliveryAddress && !state.deliveryAddress.isFriendOrder) {
    state.deliveryAddress.name = newName;
    state.deliveryAddress.phone = newPhone;
    state.deliveryAddress.receiverName = newName;
    state.deliveryAddress.receiverPhone = newPhone;
    try { localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress)); } catch (e) {}
  }

  if (Array.isArray(updatedUser.savedAddresses)) {
    updatedUser.savedAddresses = updatedUser.savedAddresses.map(a => {
      if (!a || a.isFriendOrder) return a;
      if (a.isDefault || !a.receiverPhone || String(a.receiverPhone).replace(/\D/g, '').slice(-10) === oldPhone) {
        return { ...a, receiverName: newName, receiverPhone: newPhone };
      }
      return a;
    });
  }

  state.currentUser = updatedUser;
  try { localStorage.setItem('Rasoee_current_user', JSON.stringify(updatedUser)); } catch (e) {}

  // Update Rasoee_users directory cleanly without creating duplicate phone entries
  try {
    let users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
    if (!Array.isArray(users)) users = [];
    let carriedStats = { orderCount: 0, totalSpend: 0 };
    if (oldPhone && oldPhone !== newPhone) {
      const oldEntry = users.find(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === oldPhone);
      if (oldEntry) {
        carriedStats.orderCount = oldEntry.orderCount || 0;
        carriedStats.totalSpend = oldEntry.totalSpend || 0;
      }
      users = users.filter(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) !== oldPhone);
    }
    const existingIdx = users.findIndex(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === newPhone);
    if (existingIdx >= 0) {
      users[existingIdx] = {
        ...users[existingIdx],
        ...updatedUser,
        orderCount: Math.max(users[existingIdx].orderCount || 0, carriedStats.orderCount),
        totalSpend: Math.max(users[existingIdx].totalSpend || 0, carriedStats.totalSpend)
      };
    } else {
      users.push({ ...updatedUser, ...carriedStats });
    }
    if (typeof deduplicateUsers === 'function') users = deduplicateUsers(users);
    localStorage.setItem('Rasoee_users', JSON.stringify(users));
  } catch (e) {}

  // Migrate cart & sync customer profile to Firebase RTDB
  if (oldPhone && oldPhone !== newPhone && state.cart && Object.keys(state.cart).length > 0 && typeof syncCartToCloud === 'function') {
    syncCartToCloud(newPhone, state.cart).catch(() => {});
  }
  let cloudOk = true;
  if (typeof syncCustomerToCloud === 'function') {
    try {
      cloudOk = await syncCustomerToCloud(updatedUser);
    } catch (e) {
      cloudOk = false;
    }
  }

  if (saveBtn) {
    saveBtn.disabled = false;
    saveBtn.textContent = '💾 Save Changes';
  }

  updateHeaderUserUI();
  renderSelectedAddressInDrawer();
  closeEditProfileModal();

  // Refresh Account Drawer UI cleanly
  const nameOut = document.getElementById('account-user-name');
  const phoneOut = document.getElementById('account-user-phone');
  const emailOut = document.getElementById('account-user-email');
  const summaryOut = document.getElementById('account-profile-summary');
  if (nameOut) nameOut.textContent = newName;
  if (phoneOut) phoneOut.textContent = `+91 ${newPhone}`;
  if (emailOut) {
    if (newEmail) {
      emailOut.textContent = `✉️ ${newEmail}`;
      emailOut.classList.remove('hidden');
    } else {
      emailOut.textContent = '';
      emailOut.classList.add('hidden');
    }
  }
  if (summaryOut) {
    summaryOut.textContent = newEmail ? `${newName} • ${newEmail}` : `${newName} • +91 ${newPhone}`;
  }
  if (typeof renderAccountOrders === 'function') renderAccountOrders();

  if (typeof showNotificationToast === 'function') {
    showNotificationToast(cloudOk ? '✅ Profile updated & synced!' : '✅ Profile saved locally!');
  }
}

function openCustomerProfileSettingsDrawer() {
  toggleCartDrawer(false);
  openAccountDrawer();
  setAccountDrawerTab('settings');
}

function setAccountDrawerTab(tab) {
  const ordersView = document.getElementById('account-view-orders');
  const settingsView = document.getElementById('account-view-settings');
  const ordersBtn = document.getElementById('account-tab-btn-orders');
  const settingsBtn = document.getElementById('account-tab-btn-settings');

  if (tab === 'settings') {
    if (ordersView) ordersView.classList.add('hidden');
    if (settingsView) settingsView.classList.remove('hidden');

    if (ordersBtn) {
      ordersBtn.className = "py-2.5 px-3 border-b-2 border-transparent text-gray-500 hover:text-gray-900 transition-all flex items-center gap-1.5 font-bold";
    }
    if (settingsBtn) {
      settingsBtn.className = "py-2.5 px-3 border-b-2 border-blinkit-green text-blinkit-green font-black transition-all flex items-center gap-1.5";
    }

    populateCustomerSettingsForm();
  } else {
    if (ordersView) ordersView.classList.remove('hidden');
    if (settingsView) settingsView.classList.add('hidden');

    if (ordersBtn) {
      ordersBtn.className = "py-2.5 px-3 border-b-2 border-blinkit-green text-blinkit-green font-black transition-all flex items-center gap-1.5";
    }
    if (settingsBtn) {
      settingsBtn.className = "py-2.5 px-3 border-b-2 border-transparent text-gray-500 hover:text-gray-900 transition-all flex items-center gap-1.5 font-bold";
    }

    renderAccountOrders();
  }
}

function setCustomerAddressTag(tag) {
  currentSelectedAddressTag = tag || 'Home';
  const tags = ['Home', 'Work', 'Other'];
  tags.forEach(t => {
    const btn = document.getElementById(`tag-btn-${t}`);
    if (btn) {
      if (t === currentSelectedAddressTag) {
        btn.className = "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-green-100 text-green-800 border border-green-300 shadow-2xs";
      } else {
        btn.className = "px-2 py-0.5 rounded-lg text-[10px] font-bold bg-gray-100 text-gray-700 border border-gray-200 hover:bg-gray-200";
      }
    }
  });
}

function populateCustomerSettingsForm() {
  const user = state.currentUser || {};
  const addr = user.address || state.deliveryAddress || {};

  const nameInput = document.getElementById('cust-setting-name');
  const phoneInput = document.getElementById('cust-setting-phone');
  const emailInput = document.getElementById('cust-setting-email');
  const flatInput = document.getElementById('cust-setting-flat');
  const bldgInput = document.getElementById('cust-setting-building');
  const streetInput = document.getElementById('cust-setting-street');
  const lmarkInput = document.getElementById('cust-setting-landmark');
  const cityInput = document.getElementById('cust-setting-city');
  const instSelect = document.getElementById('cust-setting-instruction');

  if (nameInput) nameInput.value = user.name || state.deliveryAddress?.name || '';
  if (phoneInput) {
    const rawPhone = user.phone || state.deliveryAddress?.phone || '';
    phoneInput.value = rawPhone ? (rawPhone.startsWith('+91') ? rawPhone : `+91 ${rawPhone}`) : '';
  }
  if (emailInput) emailInput.value = user.email || '';
  if (flatInput) flatInput.value = addr.flat || '';
  if (bldgInput) bldgInput.value = addr.building || '';
  if (streetInput) streetInput.value = addr.street || '';
  if (lmarkInput) lmarkInput.value = addr.landmark || '';
  const defaultCity = (typeof getStoreConfig === 'function' ? (getStoreConfig().city || '') : '');
  if (cityInput) cityInput.value = addr.city || defaultCity;
  if (instSelect && user.instruction) instSelect.value = user.instruction;

  setCustomerAddressTag(addr.tag || 'Home');
  renderSavedAddressesList();
}

function renderSavedAddressesList() {
  const container = document.getElementById('cust-saved-addresses-list');
  if (!container) return;

  const defaultCity = (typeof getStoreConfig === 'function' ? (getStoreConfig().city || '') : '');
  const user = state.currentUser;
  let saved = (user && Array.isArray(user.savedAddresses) && user.savedAddresses.length > 0)
    ? user.savedAddresses
    : [];

  if (saved.length === 0 && user && user.address && (user.address.flat || user.address.street)) {
    saved = [{
      id: 'addr_' + Date.now(),
      tag: user.address.tag || 'Home',
      type: user.address.tag || 'Home',
      flat: user.address.flat || '',
      building: user.address.building || '',
      street: user.address.street || '',
      landmark: user.address.landmark || '',
      city: user.address.city || defaultCity,
      isDefault: true
    }];
    user.savedAddresses = saved;
  }

  if (saved.length === 0) {
    container.innerHTML = `
      <div class="text-center py-3 text-gray-400 text-[11px] bg-gray-50 rounded-xl border border-dashed border-gray-200">
        No addresses saved yet. Click "➕ Add Another (Guided Pin 📍)" to add your delivery location.
      </div>
    `;
    return;
  }

  container.innerHTML = saved.map((item, index) => {
    const isPrimary = item.isDefault || index === 0;
    const itemTag = item.tag || item.type || 'Home';
    const tagEmoji = itemTag === 'Work' ? '🏢' : ((itemTag === 'Friend' || item.isFriendOrder) ? '🎁' : (itemTag === 'Other' ? '📍' : '🏠'));
    const fullText = [item.flat, item.building, item.street, item.landmark].filter(Boolean).join(', ');

    return `
      <div class="p-2.5 rounded-xl border ${isPrimary ? 'bg-green-50/60 border-green-200' : 'bg-gray-50 border-gray-200'} flex items-center justify-between gap-2">
        <div class="flex-1 min-w-0 cursor-pointer" onclick="setPrimarySavedAddress(${index})">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-xs">${tagEmoji}</span>
            <span class="font-bold text-gray-900 text-xs">${itemTag}</span>
            ${isPrimary ? '<span class="bg-green-100 text-green-800 text-[9px] font-black px-1.5 py-0.2 rounded-full">Primary</span>' : ''}
            ${item.distanceKm != null ? `<span class="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1.5 py-0.2 rounded-full">${item.distanceKm} km</span>` : ''}
            ${item.isFriendOrder ? '<span class="bg-amber-100 text-amber-800 text-[9px] font-bold px-1.5 py-0.2 rounded-full">🎁 Friend</span>' : ''}
          </div>
          <p class="text-[11px] text-gray-600 truncate mt-0.5" title="${escapeHtml(fullText)}">${escapeHtml(fullText)}</p>
        </div>
        <div class="flex items-center gap-1.5">
          ${!isPrimary ? `
            <button type="button" onclick="setPrimarySavedAddress(${index})" class="px-2 py-1 bg-white hover:bg-green-50 text-blinkit-green border border-green-200 rounded-lg text-[10px] font-bold cursor-pointer">
              Use
            </button>
          ` : ''}
          <button type="button" onclick="editSavedAddress('${item.id || ''}')" class="p-1 text-emerald-700 hover:text-emerald-900 rounded-lg hover:bg-emerald-50 text-xs cursor-pointer" title="Edit address on map">
            ✏️
          </button>
          <button type="button" onclick="deleteSavedAddress('${item.id || index}')" class="p-1 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 text-xs cursor-pointer" title="Remove address">
            🗑️
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function setPrimarySavedAddress(index) {
  if (!state.currentUser || !state.currentUser.savedAddresses) return;
  const list = state.currentUser.savedAddresses;
  if (!list[index]) return;

  list.forEach((item, i) => item.isDefault = (i === index));
  const chosen = list[index];

  state.deliveryAddress = chosen;
  state.selectedAddressId = chosen.id || null;

  const flatInput = document.getElementById('cust-setting-flat');
  const bldgInput = document.getElementById('cust-setting-building');
  const streetInput = document.getElementById('cust-setting-street');
  const lmarkInput = document.getElementById('cust-setting-landmark');
  const cityInput = document.getElementById('cust-setting-city');

  if (flatInput) flatInput.value = chosen.flat || '';
  if (bldgInput) bldgInput.value = chosen.building || '';
  if (streetInput) streetInput.value = chosen.street || '';
  if (lmarkInput) lmarkInput.value = chosen.landmark || '';
  const defaultCity = (typeof getStoreConfig === 'function' ? (getStoreConfig().city || '') : '');
  if (cityInput) cityInput.value = chosen.city || defaultCity;

  setCustomerAddressTag(chosen.tag || chosen.type || 'Home');
  saveCustomerProfileSettings();

  try {
    localStorage.setItem('Rasoee_address', JSON.stringify(chosen));
    localStorage.setItem('Rasoee_current_user', JSON.stringify(state.currentUser));
    if (state.currentUser?.phone && typeof syncCustomerToCloud === 'function') {
      syncCustomerToCloud(state.currentUser);
    }
  } catch (e) {}

  renderSelectedAddressInDrawer();
  updateCheckoutButtonText();
  renderSavedAddressesModalList();
}

function addNewAddressSlot() {
  if (typeof closeAccountDrawer === 'function') {
    closeAccountDrawer();
  }
  openAddressPickerModalForNew();
}

function saveCustomerProfileSettings() {
  const nameInput = document.getElementById('cust-setting-name');
  const emailInput = document.getElementById('cust-setting-email');
  const flatInput = document.getElementById('cust-setting-flat');
  const bldgInput = document.getElementById('cust-setting-building');
  const streetInput = document.getElementById('cust-setting-street');
  const lmarkInput = document.getElementById('cust-setting-landmark');
  const cityInput = document.getElementById('cust-setting-city');
  const instSelect = document.getElementById('cust-setting-instruction');

  const defaultCity = (typeof getStoreConfig === 'function' ? (getStoreConfig().city || '') : '');
  const name = nameInput ? nameInput.value.trim() : '';
  const email = emailInput ? emailInput.value.trim() : '';
  const flat = flatInput ? flatInput.value.trim() : '';
  const building = bldgInput ? bldgInput.value.trim() : '';
  const street = streetInput ? streetInput.value.trim() : '';
  const landmark = lmarkInput ? lmarkInput.value.trim() : '';
  const city = cityInput ? cityInput.value.trim() : defaultCity;
  const instruction = instSelect ? instSelect.value : 'Leave at door & ring bell';
  const tag = currentSelectedAddressTag || 'Home';

  if (!name) {
    alert("Please enter customer name.");
    nameInput?.focus();
    return;
  }
  if (!flat || !street) {
    alert("Please enter flat/house and street for delivery.");
    if (!flat) flatInput?.focus();
    else streetInput?.focus();
    return;
  }

  // Ensure current user session exists
  if (!state.currentUser) {
    state.currentUser = {
      id: 'usr_' + Date.now().toString().slice(-6),
      name: name,
      phone: state.deliveryAddress.phone || '9876543210',
      email: email,
      createdAt: new Date().toISOString()
    };
  }

  state.currentUser.name = name;
  state.currentUser.email = email;
  state.currentUser.instruction = instruction;
  state.currentUser.address = {
    flat: flat,
    building: building,
    street: street,
    landmark: landmark,
    city: city,
    tag: tag
  };

  // Maintain saved addresses list
  if (!Array.isArray(state.currentUser.savedAddresses)) {
    state.currentUser.savedAddresses = [];
  }
  let primaryFound = false;
  state.currentUser.savedAddresses.forEach(a => {
    if (a.isDefault) {
      a.flat = flat;
      a.building = building;
      a.street = street;
      a.landmark = landmark;
      a.city = city;
      a.type = tag;
      primaryFound = true;
    }
  });
  if (!primaryFound) {
    state.currentUser.savedAddresses.unshift({
      type: tag,
      flat: flat,
      building: building,
      street: street,
      landmark: landmark,
      city: city,
      isDefault: true
    });
  }

  // Save to localStorage
  localStorage.setItem('Rasoee_current_user', JSON.stringify(state.currentUser));

  // Update in Rasoee_users database
  let users = [];
  try {
    users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
  } catch (e) {
    users = [];
  }
  const uIdx = users.findIndex(u => u.phone === state.currentUser.phone);
  if (uIdx >= 0) {
    users[uIdx] = { ...users[uIdx], ...state.currentUser };
  } else {
    users.push(state.currentUser);
  }
  localStorage.setItem('Rasoee_users', JSON.stringify(users));

  // Sync to checkout delivery address
  state.deliveryAddress.name = name;
  state.deliveryAddress.phone = state.currentUser.phone;
  state.deliveryAddress.flat = flat;
  state.deliveryAddress.street = street;
  state.deliveryAddress.landmark = landmark;
  state.deliveryAddress.city = city;
  localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress));

  // Sync to cart checkout inputs
  const nameInp = document.getElementById('addr-name');
  const phoneInp = document.getElementById('addr-phone');
  const flatInp = document.getElementById('addr-flat');
  const streetInp = document.getElementById('addr-street');
  const lmarkInp = document.getElementById('addr-landmark');
  if (nameInp) nameInp.value = name;
  if (phoneInp) phoneInp.value = state.currentUser.phone;
  if (flatInp) flatInp.value = flat;
  if (streetInp) streetInp.value = street;
  if (lmarkInp) lmarkInp.value = landmark;

  // Update UI headers
  updateHeaderUserUI();

  const drawerName = document.getElementById('account-user-name');
  const drawerPhone = document.getElementById('account-user-phone');
  const drawerAddr = document.getElementById('account-user-address');
  if (drawerName) drawerName.textContent = name;
  if (drawerPhone) drawerPhone.textContent = `+91 ${state.currentUser.phone}`;
  if (drawerAddr) drawerAddr.textContent = `${flat}, ${street}`;

  // Sync to Cloud
  if (typeof syncToCloud === 'function') {
    syncToCloud();
  }

  // Render updated list
  renderSavedAddressesList();

  // Show success toast
  const successMsg = document.getElementById('settings-save-success-msg');
  if (successMsg) {
    successMsg.classList.remove('hidden');
    setTimeout(() => successMsg.classList.add('hidden'), 3500);
  }
}

function renderAccountOrders() {
  const container = document.getElementById('account-orders-container');
  if (!container) return;

  let allOrders = [];
  try {
    allOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
  } catch (e) {
    allOrders = [];
  }

  // Filter orders for current user phone or show all local device orders
  const userPhone = getActiveCustomerPhone();
  const userOrders = userPhone 
    ? allOrders.filter(o => isOrderForCustomer(o, userPhone))
    : allOrders;

  if (userOrders.length === 0) {
    container.innerHTML = `
      <div class="py-12 text-center text-gray-400 space-y-2">
        <span class="text-4xl block">🛍️</span>
        <p class="text-xs font-bold text-gray-700">No Orders Placed Yet</p>
        <p class="text-[11px] text-gray-400">Order fresh groceries delivered to your doorstep!</p>
        <button onclick="closeAccountDrawer()" class="mt-2 bg-blinkit-green text-white font-bold px-4 py-2 rounded-xl text-xs">
          Start Shopping ➔
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = userOrders.map(order => {
    const itemsPreview = order.items.map(i => `${escapeHtml(i.product.name)} × ${i.qty}`).join(', ');
    const isPaid = (order.payment?.status || '').includes('PAID');
    const status = order.status || 'Confirmed';

    let statusBadgeClass = 'bg-green-100 text-green-800 border-green-200';
    if (status.includes('Packing')) statusBadgeClass = 'bg-yellow-100 text-yellow-800 border-yellow-200';
    if (status.includes('Out')) statusBadgeClass = 'bg-blue-100 text-blue-800 border-blue-200';
    if (status.toLowerCase().includes('cancel')) statusBadgeClass = 'bg-rose-100 text-rose-800 border-rose-300 font-black';

    return `
      <div onclick="openOrderReceipt('${order.id}')" class="bg-gray-50 hover:bg-green-50/40 rounded-2xl p-4 border border-gray-200 hover:border-green-300 transition-all space-y-3 cursor-pointer">
        <div class="flex items-center justify-between">
          <div>
            <span class="font-mono font-black text-xs text-gray-900">#${order.id}</span>
            <span class="text-[10px] text-gray-400 ml-2">${new Date(order.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <span class="text-[10px] font-black px-2 py-0.5 rounded-full border ${statusBadgeClass}">
            ${escapeHtml(status)}
          </span>
        </div>

        <div class="text-xs text-gray-600 line-clamp-1 truncate" title="${itemsPreview}">
          ${itemsPreview}
        </div>

        <div class="flex items-center justify-between text-xs pt-1 border-t border-gray-200" onclick="event.stopPropagation()">
          <div>
            <span class="text-[10px] text-gray-400 block">${order.payment?.method || 'Online'}</span>
            <strong class="font-black text-sm text-[#0C831F]">₹${order.total}</strong>
          </div>

          <div class="flex items-center gap-1.5">
            <button onclick="openOrderReceipt('${order.id}')" class="px-2.5 py-1.5 bg-white hover:bg-gray-100 border border-gray-300 rounded-xl text-[11px] font-bold text-gray-700">
              🧾 Details
            </button>
            <button onclick="reorderOrder('${order.id}')" class="px-2.5 py-1.5 bg-white hover:bg-green-50 border border-green-300 rounded-xl text-[11px] font-bold text-blinkit-green">
              🔄 Reorder
            </button>
            <button onclick="trackOrder('${order.id}')" class="px-3 py-1.5 bg-blinkit-green hover:bg-blinkit-greenHover text-white rounded-xl text-[11px] font-black shadow-sm flex items-center gap-1">
              <span>⚡ Track</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// Reorder functionality
function reorderOrder(orderId) {
  let allOrders = [];
  try {
    allOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
  } catch (e) {
    allOrders = [];
  }

  const order = allOrders.find(o => o.id === orderId);
  if (!order || !order.items) return;

  order.items.forEach(i => {
    const prodId = i.product?.id;
    if (prodId) {
      state.cart[prodId] = (state.cart[prodId] || 0) + i.qty;
    }
  });

  localStorage.setItem('Rasoee_cart', JSON.stringify(state.cart));
  if (state.currentUser && state.currentUser.phone && typeof syncCartToCloud === 'function') {
    syncCartToCloud(state.currentUser.phone, state.cart);
  }
  refreshAllCartButtons();
  updateCartUI();
  closeAccountDrawer();
  toggleCartDrawer(true);
  alert("✓ Items added back into your cart!");
}

function resolveCatalogItemImage(item) {
  const direct = item?.product?.image || item?.image || '';
  if (direct) {
    return typeof normalizeImageUrl === 'function' ? normalizeImageUrl(direct) : direct;
  }
  const pid = String(item?.product?.id || item?.id || '').trim();
  const pname = String(item?.product?.name || item?.name || '').trim().toLowerCase();

  const pools = [
    Array.isArray(state?.products) ? state.products : null
  ];
  try {
    const stored = JSON.parse(
      localStorage.getItem('rasoee_fresh_products') ||
      localStorage.getItem('raosee_fresh_products') ||
      '[]'
    );
    if (Array.isArray(stored) && stored.length > 0) pools.push(stored);
  } catch (e) {}
  if (typeof DEFAULT_PRODUCTS !== 'undefined' && Array.isArray(DEFAULT_PRODUCTS)) {
    pools.push(DEFAULT_PRODUCTS);
  }

  for (const list of pools) {
    if (!Array.isArray(list) || list.length === 0) continue;
    const match = list.find(p => p && ((pid && String(p.id) === pid) || (pname && String(p.name || '').trim().toLowerCase() === pname)));
    if (match && match.image) {
      return typeof normalizeImageUrl === 'function' ? normalizeImageUrl(match.image) : match.image;
    }
  }
  return 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100';
}

// Itemized Bill Receipt Modal Controls
function openOrderReceipt(orderId) {
  // Always close account drawer first so modal displays clearly without overlay conflicts
  closeAccountDrawer();

  let allOrders = [];
  try {
    allOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
  } catch (e) {
    allOrders = [];
  }

  const order = allOrders.find(o => o.id === orderId);
  if (!order) {
    alert("Order details not found.");
    return;
  }

  const modal = document.getElementById('order-receipt-modal');
  if (!modal) {
    window.location.href = `track.html?orderId=${orderId}`;
    return;
  }

  const cfg = state.config || (typeof getStoreConfig === 'function' ? getStoreConfig() : {});
  
  const receiptCompanyEl = document.getElementById('receipt-company-name');
  if (receiptCompanyEl) receiptCompanyEl.textContent = cfg.companyName || cfg.storeName || 'Rasoee Fresh Retail Pvt Ltd';

  const receiptOutletNameEl = document.getElementById('receipt-outlet-name');
  if (receiptOutletNameEl) receiptOutletNameEl.textContent = cfg.outletName || 'Rasoee Fresh - Main Store Outlet';

  const receiptOutletAddrEl = document.getElementById('receipt-outlet-address');
  if (receiptOutletAddrEl) receiptOutletAddrEl.textContent = cfg.storeAddress || (cfg.outletName || 'Rasoee Fresh Supermarket');

  const receiptGstinEl = document.getElementById('receipt-gstin');
  if (receiptGstinEl) receiptGstinEl.textContent = cfg.gstin || '29ABCDE1234F1Z5';

  const receiptFssaiEl = document.getElementById('receipt-fssai');
  if (receiptFssaiEl) receiptFssaiEl.textContent = cfg.fssaiNumber || '11223344000123';

  const receiptFooterNoteEl = document.getElementById('receipt-footer-note');
  if (receiptFooterNoteEl) receiptFooterNoteEl.textContent = cfg.invoiceFooterNote || 'Thank you for shopping with Rasoee Fresh! Freshness guaranteed.';

  // Order Details
  const orderIdEl = document.getElementById('receipt-order-id');
  if (orderIdEl) orderIdEl.textContent = `#${order.id}`;

  const dateEl = document.getElementById('receipt-date');
  if (dateEl) dateEl.textContent = new Date(order.timestamp).toLocaleString();

  const nameEl = document.getElementById('receipt-customer-name');
  if (nameEl) nameEl.textContent = order.customer?.name || 'Customer';

  const phoneEl = document.getElementById('receipt-customer-phone');
  if (phoneEl) phoneEl.textContent = order.customer?.phone ? '+91 ' + order.customer.phone : '';

  // Safe Address extraction
  let custAddr = '';
  if (order.customer) {
    if (typeof order.customer.address === 'string') {
      custAddr = order.customer.address;
    } else if (order.customer.address && typeof order.customer.address === 'object') {
      custAddr = `${order.customer.address.flat || ''}, ${order.customer.address.street || ''}`;
    } else {
      custAddr = `${order.customer.flat || ''}, ${order.customer.street || ''}`;
    }
    if (order.customer.landmark) custAddr += ` (Landmark: ${order.customer.landmark})`;
  }
  const addrEl = document.getElementById('receipt-customer-address');
  if (addrEl) addrEl.textContent = custAddr || 'Standard Dark Store Service Zone';

  const payMethodEl = document.getElementById('receipt-payment-method');
  if (payMethodEl) payMethodEl.textContent = order.payment?.method || 'Cash / Online';

  const payRefEl = document.getElementById('receipt-payment-ref');
  if (payRefEl) payRefEl.textContent = order.payment?.paymentId ? `Transaction Ref: ${order.payment.paymentId}` : (order.payment?.status || '');

  // Live Status Badge & Tracking Link
  const statusEl = document.getElementById('receipt-order-status');
  const sLower = (order.status || 'Confirmed').toLowerCase();
  if (statusEl) {
    if (sLower.includes('cancel')) {
      statusEl.textContent = 'Cancelled ✕';
      statusEl.className = 'bg-rose-100 text-rose-800 border border-rose-300 text-[11px] font-black px-2.5 py-0.5 rounded-full';
    } else if (sLower.includes('deliver')) {
      statusEl.textContent = 'Delivered ✓';
      statusEl.className = 'bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-black px-2.5 py-0.5 rounded-full';
    } else {
      statusEl.textContent = order.status || 'Confirmed';
      statusEl.className = 'bg-green-100 text-green-800 border border-green-200 text-[11px] font-black px-2.5 py-0.5 rounded-full';
    }
  }

  const trackBtn = document.getElementById('receipt-track-btn');
  if (trackBtn) trackBtn.href = `track.html?orderId=${order.id}`;

  // Line items
  const itemsContainer = document.getElementById('receipt-items-tbody');
  let subtotal = 0;
  if (itemsContainer && order.items) {
    itemsContainer.innerHTML = order.items.map((item, idx) => {
      const unitPrice = Number(item.product?.price ?? item.price) || 0;
      const qty = Number(item.qty) || 1;
      const itemTot = roundMoney(item.total != null ? item.total : (qty * unitPrice));
      subtotal = roundMoney(subtotal + itemTot);
      const itemImg = resolveCatalogItemImage(item);
      const itemName = item.product?.name || item.name || 'Product';
      const itemUnit = item.product?.unit || item.unit || '';
      return `
        <tr class="border-b border-gray-100 text-xs">
          <td class="py-2 pr-2">
            <div class="flex items-center gap-2">
              <img src="${itemImg}" class="w-8 h-8 rounded-lg object-contain bg-white border border-gray-100 p-0.5 flex-shrink-0" onerror="this.onerror=null; this.src='https://images.unsplash.com/photo-1542838132-92c53300491e?w=80'" />
              <div>
                <div class="font-bold text-gray-900">${escapeHtml(itemName)}</div>
                <div class="text-[10px] text-gray-400">${escapeHtml(itemUnit)}</div>
              </div>
            </div>
          </td>
          <td class="py-2 text-center font-bold text-gray-800">${qty}</td>
          <td class="py-2 text-right text-gray-600">₹${unitPrice}</td>
          <td class="py-2 text-right font-black text-gray-900">₹${itemTot}</td>
        </tr>
      `;
    }).join('');
  }

  const grandTotalVal = roundMoney(Number(order.total ?? subtotal) || 0);
  let deliveryFeeVal = 0;
  if (order.deliveryFee != null) {
    deliveryFeeVal = roundMoney(Number(order.deliveryFee) || 0);
  } else if (grandTotalVal > subtotal) {
    deliveryFeeVal = roundMoney(grandTotalVal - subtotal);
  }

  const subtotalEl = document.getElementById('receipt-subtotal');
  if (subtotalEl) subtotalEl.textContent = `₹${subtotal}`;

  const deliveryEl = document.getElementById('receipt-delivery-fee');
  if (deliveryEl) {
    if (deliveryFeeVal > 0) {
      deliveryEl.textContent = `₹${deliveryFeeVal}`;
      deliveryEl.className = 'font-bold text-gray-900';
    } else {
      deliveryEl.textContent = 'FREE';
      deliveryEl.className = 'text-blinkit-green font-bold';
    }
  }

  const grandTotEl = document.getElementById('receipt-grand-total');
  if (grandTotEl) grandTotEl.textContent = `₹${grandTotalVal}`;

  modal.classList.remove('hidden');
  modal.style.display = 'flex';
}

function closeOrderReceipt() {
  const modal = document.getElementById('order-receipt-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
}

// Track Order Trigger
function trackOrder(orderId) {
  let allOrders = [];
  try {
    allOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
  } catch (e) {
    allOrders = [];
  }

  const order = allOrders.find(o => o.id === orderId);
  if (order) {
    closeAccountDrawer();
    showLiveTrackingModal(order);
  } else {
    window.location.href = `track.html?orderId=${orderId}`;
  }
}

// ================= LIVE ORDER TRACKING MODAL LOGIC =================
function showLiveTrackingModal(order) {
  state.currentTrackingOrder = order;
  const modal = document.getElementById('tracking-modal');
  if (!modal) {
    window.location.href = `track.html?orderId=${order.id}`;
    return;
  }

  updateTrackingModalContent(order);
  modal.classList.remove('hidden');
  startOrderTrackingAnimation();
}

function updateTrackingModalContent(order) {
  const orderIdEl = document.getElementById('track-order-id');
  const totalEl = document.getElementById('track-order-total');
  const itemsEl = document.getElementById('track-order-items');
  const payBadge = document.getElementById('track-payment-badge');
  const fullScreenLink = document.getElementById('track-fullscreen-link');
  const fullScreenBtn = document.getElementById('track-fullscreen-btn');
  const etaTimer = document.getElementById('track-eta-timer');
  const riderContainer = document.getElementById('track-modal-rider-container');

  if (orderIdEl) orderIdEl.textContent = `#${order.id}`;
  if (totalEl) totalEl.textContent = `₹${order.total}`;
  if (payBadge) {
    payBadge.textContent = order.payment ? order.payment.status : 'Confirmed';
  }
  const fullTrackHref = `track.html?orderId=${encodeURIComponent(order.id)}`;
  if (fullScreenLink) {
    fullScreenLink.href = fullTrackHref;
  }
  if (fullScreenBtn) {
    fullScreenBtn.href = fullTrackHref;
  }
  if (itemsEl) {
    itemsEl.innerHTML = (order.items || []).map(i => `
      <div class="text-xs text-gray-600 flex justify-between py-1">
        <span>${escapeHtml(i.product?.name || i.name || 'Item')} × ${i.qty}</span>
        <span class="font-bold text-gray-900">₹${i.total}</span>
      </div>
    `).join('');
  }

  // Update status stepper based on order.status
  const status = (order.status || 'Confirmed').toLowerCase();
  applyTrackingStepHighlights(status);

  // Status milestone badge (no fake countdown)
  if (etaTimer) {
    if (status.includes('cancel')) {
      etaTimer.textContent = "Order Cancelled ✕";
      etaTimer.className = "bg-rose-600 text-white px-2.5 py-0.5 rounded-lg text-xs font-black uppercase";
    } else if (status.includes('deliver') && !status.includes('out')) {
      etaTimer.textContent = "Delivered ✓";
      etaTimer.className = "bg-emerald-600 text-white px-2.5 py-0.5 rounded-lg text-xs font-black uppercase";
    } else if (status.includes('out') || status.includes('dispatched')) {
      etaTimer.textContent = "Out for Delivery";
      etaTimer.className = "bg-purple-600 text-white px-2.5 py-0.5 rounded-lg text-xs font-black uppercase";
    } else if (status.includes('pack')) {
      etaTimer.textContent = "Packing Items";
      etaTimer.className = "bg-blue-600 text-white px-2.5 py-0.5 rounded-lg text-xs font-black uppercase";
    } else {
      etaTimer.textContent = "Order Confirmed";
      etaTimer.className = "bg-blinkit-yellow text-blinkit-dark px-2.5 py-0.5 rounded-lg text-xs font-black uppercase";
    }
  }

  // Dynamic Rider Allotment Card or Cancellation Notice
  if (riderContainer) {
    if (status.includes('cancel')) {
      riderContainer.innerHTML = `
        <div class="bg-rose-50 rounded-2xl p-3.5 border border-rose-200 flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center text-xl font-black">
            ✕
          </div>
          <div>
            <div class="text-xs font-black text-rose-900">Order Cancelled by Supermarket</div>
            <div class="text-[10px] text-rose-700 font-medium mt-0.5">This order was cancelled by the store/operator. If you made any payment, full refund will be credited back.</div>
          </div>
        </div>
      `;
    } else if (order.rider && order.rider.name) {
      const rName = escapeHtml(order.rider.name);
      const rPhone = escapeHtml(order.rider.phone || '');
      riderContainer.innerHTML = `
        <div class="bg-emerald-50/80 rounded-2xl p-3.5 border border-emerald-200 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <div class="w-11 h-11 rounded-2xl bg-emerald-100 flex items-center justify-center text-2xl shadow-inner">
              🚴
            </div>
            <div>
              <div class="flex items-center gap-1.5">
                <span class="text-xs font-black text-gray-800">${rName}</span>
                <span class="bg-yellow-100 text-yellow-800 text-[9px] font-bold px-1.5 py-0.5 rounded">Allotted Partner</span>
              </div>
              <div class="text-[10px] text-gray-500 font-semibold">${rPhone ? '+91 ' + rPhone : 'Rasoee Store Delivery Partner'}</div>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            ${rPhone ? `
              <a href="tel:+91${rPhone}" class="w-8 h-8 rounded-xl bg-white border border-gray-200 hover:bg-gray-100 flex items-center justify-center text-xs shadow-xs" title="Call Rider">📞</a>
              <button onclick="openWhatsAppChat('Hi ${rName}, checking on my live supermarket order #${order.id}')" class="w-8 h-8 rounded-xl bg-[#25D366] hover:bg-[#20ba59] text-white flex items-center justify-center text-xs active:scale-95 shadow-xs" title="WhatsApp Rider">💬</button>
            ` : ''}
          </div>
        </div>
      `;

      const step3Desc = document.getElementById('track-step-3-desc');
      if (step3Desc) step3Desc.textContent = `Partner ${rName} assigned for doorstep delivery`;
    } else {
      riderContainer.innerHTML = `
        <div class="bg-gray-50 rounded-2xl p-3.5 border border-gray-200 flex items-center gap-3">
          <div class="w-11 h-11 rounded-2xl bg-amber-100 flex items-center justify-center text-2xl shadow-inner">
            🛵
          </div>
          <div>
            <div class="text-xs font-black text-gray-800">Delivery Partner Allocation</div>
            <div class="text-[10px] text-gray-500">Store operator is packing your items. Partner will be allotted once packed.</div>
          </div>
        </div>
      `;
    }
  }
}

function closeTrackingModal() {
  const modal = document.getElementById('tracking-modal');
  if (modal) modal.classList.add('hidden');
  if (window.trackInterval) clearInterval(window.trackInterval);
}

function applyTrackingStepHighlights(status) {
  const step1 = document.getElementById('track-step-1');
  const step2 = document.getElementById('track-step-2');
  const step3 = document.getElementById('track-step-3');
  const step4 = document.getElementById('track-step-4');
  const step5 = document.getElementById('track-step-5');

  const setNode = (node, active) => {
    if (!node) return;
    const dot = node.querySelector('span');
    const title = node.querySelector('div:first-of-type');
    if (active) {
      if (dot) dot.className = "absolute -left-[31px] top-0.5 w-4 h-4 rounded-full bg-[#0C831F] border-2 border-white ring-2 ring-green-100";
      if (title) title.className = "text-xs font-black text-gray-900";
    } else {
      if (dot) dot.className = "absolute -left-[31px] top-0.5 w-4 h-4 rounded-full bg-gray-300 border-2 border-white";
      if (title) title.className = "text-xs font-semibold text-gray-400";
    }
  };

  if (status.includes('cancel')) {
    setNode(step1, true);
    setNode(step2, false);
    setNode(step3, false);
    setNode(step4, false);
    setNode(step5, false);
    if (step1) {
      const dot = step1.querySelector('span');
      const title = step1.querySelector('div:first-of-type');
      if (dot) dot.className = "absolute -left-[31px] top-0.5 w-4 h-4 rounded-full bg-rose-600 border-2 border-white ring-2 ring-rose-200";
      if (title) title.innerHTML = `<span class="text-xs font-black text-rose-600">Order Cancelled by Store ✕</span>`;
    }
  } else if (status.includes('deliver') && !status.includes('out')) {
    setNode(step1, true);
    setNode(step2, true);
    setNode(step3, true);
    setNode(step4, true);
    setNode(step5, true);
  } else if (status.includes('out') || status.includes('dispatched')) {
    setNode(step1, true);
    setNode(step2, true);
    setNode(step3, true);
    setNode(step4, true);
    setNode(step5, false);
  } else if (status.includes('pack')) {
    setNode(step1, true);
    setNode(step2, true);
    setNode(step3, false);
    setNode(step4, false);
    setNode(step5, false);
  } else {
    setNode(step1, true);
    setNode(step2, false);
    setNode(step3, false);
    setNode(step4, false);
    setNode(step5, false);
  }
}

function startOrderTrackingAnimation() {
  if (window.trackInterval) clearInterval(window.trackInterval);

  const pollCurrentTrackingOrder = async () => {
    if (!state.currentTrackingOrder || !state.currentTrackingOrder.id || document.hidden) return;
    const modal = document.getElementById('tracking-modal');
    if (modal && modal.classList.contains('hidden')) return;

    try {
      let updated = null;
      if (typeof fetchSingleOrderFromCloud === 'function') {
        updated = await fetchSingleOrderFromCloud(state.currentTrackingOrder.id);
      } else if (typeof fetchOrdersFromCloud === 'function') {
        const cloudOrders = await fetchOrdersFromCloud();
        updated = (cloudOrders || []).find(o => o.id === state.currentTrackingOrder.id);
      }
      if (updated && updated.id) {
        state.currentTrackingOrder = updated;
        updateTrackingModalContent(updated);
        try {
          let localOrders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
          const idx = localOrders.findIndex(o => o && o.id === updated.id);
          if (idx >= 0) localOrders[idx] = updated;
          else localOrders.unshift(updated);
          localStorage.setItem('Rasoee_orders', JSON.stringify(localOrders));
          if (typeof renderAccountOrders === 'function') renderAccountOrders();
        } catch (e) {}
      }
    } catch (err) {}
  };

  // Immediate check when modal opens, then lightweight single-order poll every 6s
  pollCurrentTrackingOrder();
  window.trackInterval = setInterval(pollCurrentTrackingOrder, 6000);
}

// Cross-Tab Live Synchronization for Real-Time Order Status
function setupCrossTabSync() {
  window.addEventListener('storage', (e) => {
    if (e.key === 'Rasoee_orders') {
      if (state.currentTrackingOrder) {
        let orders = [];
        try {
          orders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
        } catch (err) {}
        const updated = orders.find(o => o.id === state.currentTrackingOrder.id);
        if (updated) {
          state.currentTrackingOrder = updated;
          updateTrackingModalContent(updated);
        }
      }
      renderAccountOrders();
    } else if (e.key === 'Rasoee_current_user' || e.key === 'Rasoee_address') {
      try {
        const u = localStorage.getItem('Rasoee_current_user');
        state.currentUser = u ? normalizeCustomerData(JSON.parse(u)) : null;
        updateHeaderUserUI();
        populateAddressFormInputs();
      } catch (err) {}
    } else if (e.key === 'Rasoee_banners' || e.key === 'rasoee_banners' || e.key === 'raosee_banners' || !e.key) {
      renderBanners();
    } else if (e.key === 'Rasoee_fresh_config') {
      try {
        state.config = typeof getStoreConfig === 'function' ? getStoreConfig() : {};
        applyBranding();
        renderAnnouncement();
      } catch (err) {}
    }
  });
}

// Order History & Customer Directory Registry
function saveRecentOrder(order, opts = {}) {
  if (!order || !order.id) return;
  try {
    let orders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
    const existingOrderIdx = orders.findIndex(o => o && o.id === order.id);
    if (existingOrderIdx >= 0) {
      orders[existingOrderIdx] = { ...orders[existingOrderIdx], ...order };
    } else {
      orders.unshift(order);
    }
    if (orders.length > 200) orders = orders.slice(0, 200);
    localStorage.setItem('Rasoee_orders', JSON.stringify(orders));

    // Register or update customer in Rasoee_users directory for Admin
    const rawPhone = order.customer?.receiverPhone || order.customer?.phone || '';
    const cleanPhone = String(rawPhone).replace(/\D/g, '').slice(-10);

    if (cleanPhone.length === 10) {
      const normCustomer = normalizeCustomerData({ ...order.customer, phone: cleanPhone });
      let users = [];
      try { users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]'); } catch (e) {}

      const existingIdx = users.findIndex(u => String(u?.phone || '').replace(/\D/g, '').slice(-10) === cleanPhone);
      if (existingIdx >= 0) {
        users[existingIdx] = {
          ...users[existingIdx],
          ...normCustomer,
          id: users[existingIdx].id || ('usr_' + cleanPhone),
          phone: cleanPhone,
          orderCount: (users[existingIdx].orderCount || 0) + 1,
          lastOrderDate: new Date().toISOString(),
          totalSpend: Math.round(((users[existingIdx].totalSpend || 0) + (Number(order.total) || 0) + Number.EPSILON) * 100) / 100
        };
      } else {
        users.push({
          ...normCustomer,
          id: 'usr_' + cleanPhone,
          phone: cleanPhone,
          lastOrderDate: new Date().toISOString(),
          orderCount: 1,
          totalSpend: Number(order.total) || 0
        });
      }

      if (typeof deduplicateUsers === 'function') {
        users = deduplicateUsers(users);
      }
      localStorage.setItem('Rasoee_users', JSON.stringify(users));

      // Safely sync customer profile to Cloud RTDB
      try {
        if (typeof syncCustomerToCloud === 'function') {
          syncCustomerToCloud(users.find(u => u.phone === cleanPhone) || normCustomer);
        }
      } catch (custSyncErr) {
        console.warn("Non-blocking customer sync warning:", custSyncErr);
      }
    }

    // Real-time Cloud RTDB sync for multi-device Operator, Admin & Customer profile
    if (!opts.skipCloudSync) {
      try {
        if (typeof syncOrderToCloud === 'function') {
          syncOrderToCloud(order);
        }
      } catch (orderSyncErr) {
        console.warn("Non-blocking order sync warning:", orderSyncErr);
      }
    }
  } catch (e) {
    console.warn("Could not save order", e);
  }
}

// Auto-retry any unsynced local orders on startup and when network reconnects
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (typeof syncPendingOrdersToCloud === 'function') syncPendingOrdersToCloud();
  });
  setTimeout(() => {
    if (typeof syncPendingOrdersToCloud === 'function') syncPendingOrdersToCloud();
  }, 3000);
}

// Search & Placeholder rotation
function setupSearchPlaceholderRotation() {
  const mobInput = document.getElementById('search-input');
  const deskInput = document.getElementById('search-input-desktop');
  if (!mobInput && !deskInput) return;

  const placeholders = [
    'Search "farm fresh tomatoes"...',
    'Search "Amul butter & cow milk"...',
    'Search "Aashirvaad chakki atta"...',
    'Search "Shimla apples & bananas"...',
    'Search "Maggi noodles & chips"...',
    'Search "Fortune sunflower oil"...'
  ];

  let idx = 0;
  setInterval(() => {
    idx = (idx + 1) % placeholders.length;
    const placeholder = placeholders[idx];
    if (mobInput && document.activeElement !== mobInput && mobInput.value === '') {
      mobInput.setAttribute('placeholder', placeholder);
    }
    if (deskInput && document.activeElement !== deskInput && deskInput.value === '') {
      deskInput.setAttribute('placeholder', placeholder);
    }
  }, 3000);
}

// Search synchronization & clearing
function handleSearchSync(val) {
  state.searchQuery = (val || '').trimStart();
  const mob = document.getElementById('search-input');
  const desk = document.getElementById('search-input-desktop');
  const mobClear = document.getElementById('search-clear-btn');
  const deskClear = document.getElementById('search-clear-desktop-btn');

  if (mob && mob.value !== state.searchQuery) mob.value = state.searchQuery;
  if (desk && desk.value !== state.searchQuery) desk.value = state.searchQuery;

  if (mobClear) mobClear.classList.toggle('hidden', !state.searchQuery);
  if (deskClear) deskClear.classList.toggle('hidden', !state.searchQuery);

  renderProducts();
}

function clearSearchInput() {
  handleSearchSync('');
  const mob = document.getElementById('search-input');
  const desk = document.getElementById('search-input-desktop');
  if (mob) mob.value = '';
  if (desk) desk.value = '';
}

// Event Listeners
function setupEventListeners() {
  const mobInput = document.getElementById('search-input');
  if (mobInput) {
    mobInput.addEventListener('input', (e) => handleSearchSync(e.target.value));
  }
  const deskInput = document.getElementById('search-input-desktop');
  if (deskInput) {
    deskInput.addEventListener('input', (e) => handleSearchSync(e.target.value));
  }

  // Proactively populate address form inputs on startup
  populateAddressFormInputs();

  const inputs = ['addr-name', 'addr-phone', 'addr-flat', 'addr-street', 'addr-landmark', 'addr-notes'];
  inputs.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      const key = id.replace('addr-', '');
      const handleInputChange = () => {
        if (key === 'notes') {
          state.deliveryAddress.instructions = el.value.trim();
        } else {
          state.deliveryAddress[key] = el.value.trim();
        }
        localStorage.setItem('Rasoee_address', JSON.stringify(state.deliveryAddress));
      };

      el.addEventListener('input', handleInputChange);
      el.addEventListener('change', handleInputChange);

      // Realtime Customer Profile Lookup on Mobile Number (Instant auto-fill across devices)
      if (id === 'addr-phone') {
        const handlePhoneLookup = async () => {
          const rawPhone = el.value.replace(/\D/g, '').slice(-10);
          if (rawPhone.length === 10) {
            // 1. Instant local lookup in Rasoee_users
            try {
              const users = JSON.parse(localStorage.getItem('Rasoee_users') || '[]');
              const matched = users.find(u => u.phone === rawPhone);
              if (matched) {
                const norm = normalizeCustomerData(matched);
                if (norm && norm.flat) {
                  populateAddressFormInputs(norm);
                  if (!state.currentUser) {
                    state.currentUser = norm;
                    localStorage.setItem('Rasoee_current_user', JSON.stringify(norm));
                    updateHeaderUserUI();
                  }
                  return;
                }
              }
            } catch (err) {}

            // 2. Realtime Cloud RTDB lookup across devices
            if (typeof fetchCustomerFromCloud === 'function') {
              try {
                const cloudCust = await fetchCustomerFromCloud(rawPhone);
                if (cloudCust && (cloudCust.flat || cloudCust.name || cloudCust.street)) {
                  const norm = normalizeCustomerData(cloudCust);
                  if (norm) {
                    populateAddressFormInputs(norm);
                    if (!state.currentUser) {
                      state.currentUser = norm;
                      localStorage.setItem('Rasoee_current_user', JSON.stringify(norm));
                      updateHeaderUserUI();
                    }
                  }
                }
              } catch (err) {}
            }
          }
        };

        el.addEventListener('input', handlePhoneLookup);
        el.addEventListener('blur', handlePhoneLookup);
        el.addEventListener('change', handlePhoneLookup);
      }
    }
  });

  // Modal OTP inputs auto-advance, backspace navigation, paste handling, and Enter submit
  const otpInputs = document.querySelectorAll('.modal-otp-digit');
  otpInputs.forEach((input, index) => {
    input.addEventListener('input', (e) => {
      const val = e.target.value.replace(/\D/g, '');
      e.target.value = val ? val.slice(-1) : '';
      if (e.target.value && index < otpInputs.length - 1) {
        otpInputs[index + 1].focus();
      }
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !e.target.value && index > 0) {
        otpInputs[index - 1].focus();
      } else if (e.key === 'Enter') {
        handleModalVerifyOtp();
      }
    });

    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
      if (text) {
        for (let i = 0; i < otpInputs.length; i++) {
          otpInputs[i].value = text[i] || '';
        }
        if (text.length >= otpInputs.length || text.length >= 4) {
          const targetIndex = Math.min(text.length - 1, otpInputs.length - 1);
          if (otpInputs[targetIndex]) otpInputs[targetIndex].focus();
          setTimeout(handleModalVerifyOtp, 150);
        } else if (otpInputs[text.length]) {
          otpInputs[text.length].focus();
        }
      }
    });
  });
}

function checkUrlParamsForTracking() {
  const urlParams = new URLSearchParams(window.location.search);
  const trackId = urlParams.get('track');
  if (trackId) {
    const orders = JSON.parse(localStorage.getItem('Rasoee_orders') || '[]');
    if (trackId === 'last' && orders.length > 0) {
      showLiveTrackingModal(orders[0]);
    } else {
      const matched = orders.find(o => o.id === trackId || o.id === `RF-${trackId}`);
      if (matched) showLiveTrackingModal(matched);
    }
  }
}

// Quick helper
function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

// ================= MULTI-DEVICE LIVE CART SYNCHRONIZATION =================
function refreshAllCartButtons() {
  if (!state.products || !Array.isArray(state.products)) return;
  state.products.forEach(p => {
    const btn = document.getElementById(`btn-container-${p.id}`);
    if (btn) {
      btn.innerHTML = renderCartButton(p.id, state.cart[p.id] || 0);
    }
  });
}

let isSyncingCartFromCloud = false;
async function pullCloudCartAndRefresh() {
  if (isSyncingCartFromCloud) return;
  if (!state.currentUser || !state.currentUser.phone || typeof fetchCartFromCloud !== 'function') return;
  isSyncingCartFromCloud = true;
  try {
    const cloudCart = await fetchCartFromCloud(state.currentUser.phone);
    if (cloudCart && typeof cloudCart === 'object') {
      const currentCartStr = JSON.stringify(state.cart || {});
      const cloudCartStr = JSON.stringify(cloudCart);
      if (currentCartStr !== cloudCartStr) {
        state.cart = cloudCart;
        localStorage.setItem('Rasoee_cart', JSON.stringify(state.cart));
        refreshAllCartButtons();
        updateCartUI();
      }
    }
  } catch (e) {
  } finally {
    isSyncingCartFromCloud = false;
  }
}

// Sync cart when switching devices or resuming tabs (responsive 10s throttle, only for logged-in user)
let lastCartSyncTime = 0;
function pullCloudCartThrottled() {
  if (state.currentUser?.phone && (Date.now() - lastCartSyncTime > 10 * 1000)) {
    lastCartSyncTime = Date.now();
    pullCloudCartAndRefresh();
  }
}
window.addEventListener('focus', pullCloudCartThrottled);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    pullCloudCartThrottled();
  }
});
// Blind 15-second background loop removed; sync now triggers precisely when switching devices/tabs or opening cart
