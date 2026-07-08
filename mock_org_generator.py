"""
Mock Salesforce org data generator.
Produces realistic org metadata for three health personas without
requiring real Salesforce credentials.

Usage:
    python mock_org_generator.py --persona high_risk
    python mock_org_generator.py --persona healthy
    python mock_org_generator.py --persona bloated_stable
    python mock_org_generator.py --list-personas
"""

import json
import random
import argparse
from datetime import datetime, timedelta
from pathlib import Path


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _days_ago(n: int) -> str:
    return (datetime.utcnow() - timedelta(days=n)).isoformat() + "Z"


def _random_id(prefix: str, length: int = 15) -> str:
    chars = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    return prefix + "".join(random.choices(chars, k=length))


# ---------------------------------------------------------------------------
# Sub-generators
# ---------------------------------------------------------------------------

def _gen_users(persona: str):
    base = [
        {
            "id": _random_id("005"),
            "name": "Alice Ramírez",
            "username": "alice.ramirez@acme.sf",
            "profile": "System Administrator",
            "is_active": True,
            "last_login": _days_ago(2),
            "mfa_enabled": True,
            "ip_restrictions": True,
        },
        {
            "id": _random_id("005"),
            "name": "Bob Chen",
            "username": "bob.chen@acme.sf",
            "profile": "System Administrator",
            "is_active": True,
            "last_login": _days_ago(1),
            "mfa_enabled": True,
            "ip_restrictions": True,
        },
    ]

    if persona == "high_risk":
        base += [
            {
                "id": _random_id("005"),
                "name": "Charlie Dormant",
                "username": "charlie.old@acme.sf",
                "profile": "System Administrator",
                "is_active": True,
                "last_login": _days_ago(210),  # dormant admin
                "mfa_enabled": False,
                "ip_restrictions": False,
            },
            {
                "id": _random_id("005"),
                "name": "Dana Left",
                "username": "dana.left@acme.sf",
                "profile": "System Administrator",
                "is_active": True,
                "last_login": _days_ago(365),  # ex-employee account still active
                "mfa_enabled": False,
                "ip_restrictions": False,
            },
        ]
    elif persona == "bloated_stable":
        base += [
            {
                "id": _random_id("005"),
                "name": "Ed Builder",
                "username": "ed.builder@acme.sf",
                "profile": "Standard User",
                "is_active": True,
                "last_login": _days_ago(5),
                "mfa_enabled": True,
                "ip_restrictions": False,
            },
        ]
    return base


def _gen_permission_sets(persona: str):
    healthy = [
        {
            "id": _random_id("0PS"),
            "name": "SalesRepAccess",
            "description": "Standard sales rep permissions",
            "object_permissions": 4,
            "field_permissions": 12,
            "system_permissions": [],
            "assigned_users": 45,
            "last_used": _days_ago(1),
        },
        {
            "id": _random_id("0PS"),
            "name": "ServiceAgentAccess",
            "description": "Service cloud permissions",
            "object_permissions": 3,
            "field_permissions": 8,
            "system_permissions": [],
            "assigned_users": 30,
            "last_used": _days_ago(0),
        },
    ]

    risky = [
        {
            "id": _random_id("0PS"),
            "name": "TempDevAccess_2021",
            "description": "",
            "object_permissions": 60,  # excessive
            "field_permissions": 200,
            "system_permissions": ["ModifyAllData", "ViewAllData", "ManageUsers"],  # dangerous
            "assigned_users": 12,
            "last_used": _days_ago(195),  # unused >180 days
        },
        {
            "id": _random_id("0PS"),
            "name": "MigrationAccess_Q2",
            "description": "Created for migration project",
            "object_permissions": 45,
            "field_permissions": 150,
            "system_permissions": ["ModifyAllData"],
            "assigned_users": 8,
            "last_used": _days_ago(250),  # very stale
        },
    ]

    orphaned = [
        {
            "id": _random_id("0PS"),
            "name": "OldIntegrationPerms",
            "description": "Legacy ERP integration",
            "object_permissions": 15,
            "field_permissions": 40,
            "system_permissions": [],
            "assigned_users": 0,  # no active assignments
            "last_used": _days_ago(400),
        },
    ]

    if persona == "healthy":
        return healthy
    elif persona == "high_risk":
        return healthy + risky
    else:
        return healthy + orphaned + risky[:1]


def _gen_sharing_rules(persona: str):
    base = [
        {
            "id": _random_id("0A4"),
            "object": "Account",
            "type": "criteria_based",
            "access_level": "Read",
            "description": "Regional account sharing",
        },
    ]
    if persona == "high_risk":
        base += [
            {
                "id": _random_id("0A4"),
                "object": "Opportunity",
                "type": "owner_based",
                "access_level": "ReadWrite",
                "description": "",
                "shares_with": "AllInternalUsers",  # overly broad
            },
            {
                "id": _random_id("0A4"),
                "object": "Case",
                "type": "owner_based",
                "access_level": "ReadWrite",
                "description": "",
                "shares_with": "AllInternalUsers",
            },
        ]
    return base


def _gen_flows(persona: str):
    healthy_flows = [
        {
            "id": _random_id("301"),
            "name": "Lead_Assignment_Flow",
            "type": "AutoLaunchedFlow",
            "api_version": "58.0",
            "status": "Active",
            "last_run": _days_ago(0),
            "error_rate": 0.001,
            "run_count_30d": 4500,
        },
        {
            "id": _random_id("301"),
            "name": "Case_Escalation_Flow",
            "type": "AutoLaunchedFlow",
            "api_version": "58.0",
            "status": "Active",
            "last_run": _days_ago(1),
            "error_rate": 0.002,
            "run_count_30d": 2100,
        },
    ]

    if persona == "healthy":
        return healthy_flows

    problematic = [
        {
            "id": _random_id("301"),
            "name": "Old_Opportunity_Router",
            "type": "AutoLaunchedFlow",
            "api_version": "44.0",  # very old API version
            "status": "Active",
            "last_run": _days_ago(200),
            "error_rate": 0.18,  # high error rate
            "run_count_30d": 0,
        },
        {
            "id": _random_id("301"),
            "name": "Deactivated_Migration_Flow",
            "type": "AutoLaunchedFlow",
            "api_version": "52.0",
            "status": "Inactive",
            "last_run": _days_ago(500),
            "error_rate": 0.0,
            "run_count_30d": 0,
        },
    ]

    bloat_flows = [
        {
            "id": _random_id("301"),
            "name": f"Legacy_Flow_{i}",
            "type": "ScreenFlow",
            "api_version": "50.0",
            "status": "Inactive",
            "last_run": _days_ago(random.randint(200, 600)),
            "error_rate": 0.0,
            "run_count_30d": 0,
        }
        for i in range(1, 8)
    ]

    if persona == "high_risk":
        return healthy_flows + problematic
    else:
        return healthy_flows + problematic[:1] + bloat_flows


def _gen_custom_objects(persona: str):
    base = [
        {
            "id": _random_id("01I"),
            "api_name": "Customer_Health__c",
            "label": "Customer Health",
            "record_count": 12500,
            "last_record_created": _days_ago(0),
            "fields": _gen_custom_fields("active", persona),
            "has_index": True,
        },
        {
            "id": _random_id("01I"),
            "api_name": "Project_Tracker__c",
            "label": "Project Tracker",
            "record_count": 3400,
            "last_record_created": _days_ago(1),
            "fields": _gen_custom_fields("active", persona),
            "has_index": True,
        },
    ]

    if persona != "healthy":
        base += [
            {
                "id": _random_id("01I"),
                "api_name": "Legacy_Integration__c",
                "label": "Legacy Integration",
                "record_count": 890000,  # large unindexed object
                "last_record_created": _days_ago(190),
                "fields": _gen_custom_fields("stale", persona),
                "has_index": False,  # dangerous
            },
            {
                "id": _random_id("01I"),
                "api_name": "Temp_Migration_Data__c",
                "label": "Temp Migration Data",
                "record_count": 0,
                "last_record_created": _days_ago(400),
                "fields": [],
                "has_index": False,
                "is_empty": True,
            },
        ]

    return base


def _gen_custom_fields(category: str, persona: str):
    if category == "active":
        return [
            {"api_name": f"field_{i}__c", "last_modified": _days_ago(random.randint(1, 30)), "in_use": True}
            for i in range(1, 6)
        ]
    else:
        fields = [
            {"api_name": f"old_field_{i}__c", "last_modified": _days_ago(random.randint(200, 500)), "in_use": False}
            for i in range(1, 4)
        ]
        if persona == "bloated_stable":
            fields += [
                {"api_name": f"bloat_field_{i}__c", "last_modified": _days_ago(random.randint(300, 700)), "in_use": False}
                for i in range(1, 12)
            ]
        return fields


def _gen_apex_classes(persona: str):
    modern = [
        {
            "id": _random_id("01p"),
            "name": "AccountTriggerHandler",
            "api_version": "58.0",
            "last_modified": _days_ago(10),
            "status": "Active",
            "test_coverage": 88,
            "is_deprecated": False,
        },
        {
            "id": _random_id("01p"),
            "name": "LeadConversionService",
            "api_version": "57.0",
            "last_modified": _days_ago(30),
            "status": "Active",
            "test_coverage": 92,
            "is_deprecated": False,
        },
    ]

    stale = [
        {
            "id": _random_id("01p"),
            "name": "LegacySOQLHelper",
            "api_version": "30.0",  # extremely old
            "last_modified": _days_ago(800),
            "status": "Active",
            "test_coverage": 12,  # dangerously low
            "is_deprecated": True,
        },
        {
            "id": _random_id("01p"),
            "name": "OldIntegrationAdapter",
            "api_version": "35.0",
            "last_modified": _days_ago(600),
            "status": "Active",
            "test_coverage": 0,  # no coverage
            "is_deprecated": True,
        },
    ]

    if persona == "healthy":
        return modern
    return modern + stale


def _gen_api_usage(persona: str):
    if persona == "healthy":
        return {
            "daily_api_requests": 45000,
            "daily_api_limit": 1000000,
            "concurrent_api_requests": 8,
            "concurrent_api_limit": 25,
            "bulk_api_batches_24h": 120,
            "bulk_api_limit": 10000,
            "soql_queries_per_request_avg": 42,
            "soql_limit": 100,
        }
    elif persona == "high_risk":
        return {
            "daily_api_requests": 870000,  # 87% — near limit
            "daily_api_limit": 1000000,
            "concurrent_api_requests": 22,  # near limit
            "concurrent_api_limit": 25,
            "bulk_api_batches_24h": 9200,  # 92%
            "bulk_api_limit": 10000,
            "soql_queries_per_request_avg": 88,  # near limit
            "soql_limit": 100,
        }
    else:
        return {
            "daily_api_requests": 620000,  # 62%
            "daily_api_limit": 1000000,
            "concurrent_api_requests": 14,
            "concurrent_api_limit": 25,
            "bulk_api_batches_24h": 5500,
            "bulk_api_limit": 10000,
            "soql_queries_per_request_avg": 65,
            "soql_limit": 100,
        }


def _gen_storage(persona: str):
    if persona == "healthy":
        return {"data_storage_mb": 2100, "data_storage_limit_mb": 10240, "file_storage_mb": 800, "file_storage_limit_mb": 20480}
    elif persona == "high_risk":
        return {"data_storage_mb": 9800, "data_storage_limit_mb": 10240, "file_storage_mb": 18500, "file_storage_limit_mb": 20480}
    else:
        return {"data_storage_mb": 7600, "data_storage_limit_mb": 10240, "file_storage_mb": 12000, "file_storage_limit_mb": 20480}


def _gen_reports_dashboards(persona: str):
    reports = [
        {"id": _random_id("00O"), "name": "Q3 Pipeline Report", "last_run": _days_ago(1), "run_count_30d": 145},
        {"id": _random_id("00O"), "name": "Support Backlog", "last_run": _days_ago(0), "run_count_30d": 312},
    ]
    dashboards = [
        {"id": _random_id("01Z"), "name": "Sales Leadership Dashboard", "last_viewed": _days_ago(0), "view_count_30d": 890},
        {"id": _random_id("01Z"), "name": "Service Metrics", "last_viewed": _days_ago(2), "view_count_30d": 220},
    ]

    if persona != "healthy":
        reports += [
            {"id": _random_id("00O"), "name": f"Old_Report_{i}", "last_run": _days_ago(random.randint(200, 500)), "run_count_30d": 0}
            for i in range(1, 6 if persona == "bloated_stable" else 3)
        ]
        dashboards += [
            {"id": _random_id("01Z"), "name": f"Archived_Dashboard_{i}", "last_viewed": _days_ago(random.randint(190, 400)), "view_count_30d": 0}
            for i in range(1, 5 if persona == "bloated_stable" else 2)
        ]

    return {"reports": reports, "dashboards": dashboards}


# ---------------------------------------------------------------------------
# Persona factory
# ---------------------------------------------------------------------------

PERSONAS = {
    "healthy": {
        "org_name": "GreenField Industries",
        "description": "Well-maintained org, active admin, MFA enforced, no major debt",
        "edition": "Enterprise",
    },
    "high_risk": {
        "org_name": "RedAlert Corp",
        "description": "Dormant admins, MFA gaps, near API limits, dangerous permission sets",
        "edition": "Enterprise",
    },
    "bloated_stable": {
        "org_name": "BigCo Enterprises",
        "description": "Operationally stable but significant technical debt and unused resources",
        "edition": "Unlimited",
    },
}


def generate_org(persona: str = "high_risk") -> dict:
    if persona not in PERSONAS:
        raise ValueError(f"Unknown persona '{persona}'. Choose from: {list(PERSONAS.keys())}")

    meta = PERSONAS[persona]
    rd = _gen_reports_dashboards(persona)

    return {
        "org_id": _random_id("00D"),
        "org_name": meta["org_name"],
        "persona": persona,
        "description": meta["description"],
        "edition": meta["edition"],
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "users": _gen_users(persona),
        "permission_sets": _gen_permission_sets(persona),
        "sharing_rules": _gen_sharing_rules(persona),
        "flows": _gen_flows(persona),
        "custom_objects": _gen_custom_objects(persona),
        "apex_classes": _gen_apex_classes(persona),
        "api_usage": _gen_api_usage(persona),
        "storage": _gen_storage(persona),
        "reports": rd["reports"],
        "dashboards": rd["dashboards"],
    }


def save_org(persona: str, output_dir: str = "data") -> Path:
    Path(output_dir).mkdir(exist_ok=True)
    org = generate_org(persona)
    path = Path(output_dir) / f"org_{persona}.json"
    path.write_text(json.dumps(org, indent=2))
    return path


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate mock Salesforce org data")
    parser.add_argument("--persona", choices=list(PERSONAS.keys()), default="high_risk")
    parser.add_argument("--output-dir", default="data")
    parser.add_argument("--list-personas", action="store_true")
    args = parser.parse_args()

    if args.list_personas:
        for name, meta in PERSONAS.items():
            print(f"  {name:20s} — {meta['description']}")
    else:
        path = save_org(args.persona, args.output_dir)
        print(f"Generated org data → {path}")
