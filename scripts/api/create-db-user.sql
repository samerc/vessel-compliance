-- The API's own MySQL user: it reads what it needs to check a request and adds to api_requests.
-- It cannot change or delete any record. Run as the database administrator, after the app update
-- that creates api_requests. Replace CHANGE_ME (twice the same password: here and in
-- db/api-db-config.json) and, if the laptop is not on 192.168.x.x, the host pattern.
-- To revoke: DROP USER 'vc_api'@'192.168.%';

CREATE USER 'vc_api'@'192.168.%' IDENTIFIED BY 'CHANGE_ME';

GRANT SELECT ON vessel_compliance.api_requests TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.vessels TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.flag_states TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.vessel_types TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.classification_societies TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.fleets TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.entities TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.vessel_assureds TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.policy_types TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.policy_type_conditions TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.policy_type_characteristics TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.vessel_dynamic_policies TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.vessel_policy_values TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.vessel_policy_assureds TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.policy_documents TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.condition_surveys TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.condition_survey_types TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.survey_defects TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.survey_attachments TO 'vc_api'@'192.168.%';
GRANT SELECT ON vessel_compliance.surveyors TO 'vc_api'@'192.168.%';
GRANT INSERT ON vessel_compliance.api_requests TO 'vc_api'@'192.168.%';
