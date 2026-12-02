import { getSessionFromRequest } from "@/lib/ornaverse/session";
import { signOneviewToken } from "@/lib/oneview/token";
import { findFullMobileForCustomer } from "@/lib/mongo/buyerPurchases";

const fullMobile = (value) => (/^\+?\d[\d\s-]{9,}$/.test(String(value ?? '').trim()) ? String(value).replace(/\D/g, '').slice(-10) : null);

export async function POST(request) {
    if(!(await getSessionFromRequest(request))) {
        return Response.json({ error: 'Not Authenticated' }, { status: 401 })
    }

    let body;
    try {
        body = await request.json();
    } catch (error) {
        return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const partyId = Number(body?.partyId);
    if(!Number.isInteger(partyId) || partyId <= 0) {
        return Response.json({ error: 'partyId is required' }, { status: 400 })
    }

    // Store logins only see masked mobiles; a fragment like "5670" made OneView open another customer's profile.
    let mobile = fullMobile(body?.mobile);
    if(!mobile) {
        mobile = await findFullMobileForCustomer(partyId).catch((err) => {
            console.warn('[api/oneview/token] mobile lookup failed', err?.message);
            return null;
        });
    }

    try {
        const token = signOneviewToken({ partyId, mobile })
        return Response.json({ token })
    } catch (err) {
        console.error('[api/oneview/token] POST', err);
        return Response.json({ error: 'Failed to generate token' }, { status: 500 });
    }
}
