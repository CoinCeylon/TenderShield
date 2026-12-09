// One vault per page load, shared by the buyer and supplier portals. The derived key lives only
// inside this object while unlocked.
import { defaultVaultStorage } from './storage'
import { BrowserBidVault } from './vault'

export const vault = new BrowserBidVault(defaultVaultStorage())
