import { LightningElement } from 'lwc';

/**
 * Container that makes the actor split explicit and visible instead of leaving it
 * to a verbal explanation: "My Org" (single-tenant, what a real customer's admin
 * sees) and "Portfolio" (the vendor's own internal Customer Success view across all
 * customers) are structurally different tabs, not one screen with a dropdown.
 */
export default class CustomerHealthConsole extends LightningElement {}
