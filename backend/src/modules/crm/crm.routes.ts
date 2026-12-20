import { createRouter } from '../../common/router.ts';
import { crmController as c } from './crm.controller.ts';

const r = createRouter();
const read = { permission: 'crm.read' } as const;
const manage = { permission: 'crm.manage' } as const;
const complaints = { permission: 'crm.complaints.manage' } as const;
// The enquiry desk (front desk) logs and follows up enquiries without the rest of CRM.
const enquiryRead = { anyPermission: ['crm.read', 'crm.enquiries.manage'] } as const;
const enquiryWrite = { anyPermission: ['crm.manage', 'crm.enquiries.manage'] } as const;

r.get('/crm/assignees', enquiryRead, c.assignees);

r.get('/crm/leads', enquiryRead, c.listLeads);
r.post('/crm/leads', enquiryWrite, c.createLead);
r.get('/crm/leads/:id', enquiryRead, c.getLead);
r.patch('/crm/leads/:id', enquiryWrite, c.updateLead);
r.post('/crm/leads/:id/status', enquiryWrite, c.changeLeadStatus);

r.get('/crm/tasks', enquiryRead, c.listTasks);
r.post('/crm/tasks', enquiryWrite, c.createTask);
r.post('/crm/tasks/:id/complete', enquiryWrite, c.completeTask);

r.get('/crm/campaigns', enquiryRead, c.listCampaigns);
r.post('/crm/campaigns', manage, c.createCampaign);
r.patch('/crm/campaigns/:id', manage, c.updateCampaign);
r.post('/crm/campaigns/:id/messages', manage, c.sendCampaignMessage);

r.get('/crm/referral-sources', enquiryRead, c.listReferralSources);
r.post('/crm/referral-sources', manage, c.createReferralSource);
r.get('/crm/referral-sources/report', read, c.referralReport);
r.patch('/crm/referral-sources/:id', manage, c.updateReferralSource);

r.get('/crm/complaints', read, c.listComplaints);
r.post('/crm/complaints', complaints, c.createComplaint);
r.get('/crm/complaints/:id', read, c.getComplaint);
r.patch('/crm/complaints/:id', complaints, c.updateComplaint);
r.post('/crm/complaints/:id/status', complaints, c.changeComplaintStatus);

r.get('/crm/feedback', read, c.listFeedback);

export const crmRoutes = r.router;
