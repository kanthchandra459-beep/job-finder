// Skill names with the other ways people write them. Used to compare postings with resumes
// and to stop any resume wording from naming a skill the person has not shown.
import { escapeRe } from './text.js';

const raw = `
Azure=microsoft azure|AWS=amazon web services|GCP=google cloud,google cloud platform|Kubernetes=k8s,AKS,EKS,GKE|Docker|containers=containerization,containerized,containerize,containerised|OpenShift|Helm|Istio=service mesh
Terraform|CloudFormation|Bicep=ARM templates|Pulumi|Ansible|Chef|Puppet|infrastructure as code=IaC,infrastructure-as-code
CI/CD=CICD,continuous integration,continuous delivery,continuous deployment,build pipelines,deployment pipelines|Jenkins|GitHub Actions|GitLab=gitlab ci|Azure DevOps|Argo CD=argocd|GitOps|Git=github,bitbucket|Maven|Nexus|SonarQube|Artifactory
DevOps|DevSecOps|SRE=site reliability,site reliability engineering|platform engineering|release management|change management|incident management=incident response,on-call|disaster recovery=business continuity|high availability|observability|monitoring|Prometheus|Grafana|Splunk|Datadog|Dynatrace|New Relic|ELK=elasticsearch,logstash,kibana|ITIL|ServiceNow
Linux=unix,red hat,rhel,ubuntu|Windows Server|VMware=vsphere|networking=VNet,VPC,TCP/IP,DNS,load balancing|cloud security=IAM,identity and access management,zero trust|cost optimization=FinOps,cloud cost|cloud migration=migrated to the cloud,migration to the cloud|cloud architecture=solution architecture,reference architecture,reference architectures|microservices|serverless=lambda,azure functions|Active Directory=entra,azure ad|SSO=single sign-on
Python|Java|JavaScript|TypeScript|C#=.net,dotnet,asp.net|C++|Golang=go language|Ruby|PHP|Scala|Rust|Kotlin=jetpack compose|Swift=swiftui|Android|iOS|mobile development=mobile app,mobile apps,react native,flutter|Bash=shell scripting|PowerShell|SQL|Node.js=nodejs|React=react.js,reactjs|Angular|Vue|Spring Boot=spring framework|REST API=rest apis,restful,api design|GraphQL|HTML|CSS
PostgreSQL=postgres|MySQL|Oracle|SQL Server|MongoDB|Redis|Kafka=event streaming|RabbitMQ|Snowflake|Databricks|Spark=pyspark|Airflow|dbt|ETL=ELT,data pipelines|data warehouse=data warehousing|Power BI|Tableau|Excel=spreadsheets|data analysis=data analytics|machine learning=ML models,MLOps|generative AI=GenAI,LLM,LLMs,large language models|data modeling|statistics|deep learning=pytorch,tensorflow
Agile=scrum,kanban,sprint planning|Jira|Confluence|project management|program management|PMP|product management|product roadmap=roadmap,roadmaps|stakeholder management=stakeholder engagement,stakeholders|vendor management=vendors|budget management=budgets,budgeting,p&l|risk management|delivery management=service delivery,delivery manager|business analysis=requirements gathering|SDLC=software development life cycle|quality assurance=QA|test automation=automated testing,selenium,cypress|SLA=slas,service level agreements
people management=people manager,direct reports,performance reviews,staff management,team management,manage a team,managing a team,managed a team|team leadership=team lead,lead a team,led a team,leading a team,technical leadership,led team|mentoring=mentor,mentored,coaching|hiring=recruiting,recruitment,interviewing candidates
HIPAA|HITRUST|SOC 2=soc2|PCI DSS=pci|FedRAMP|NIST|GDPR|SOX|compliance=regulatory compliance|information security=cybersecurity|audit=auditing,audits
Epic=epic systems|Cerner=oracle health|EHR=EMR,electronic health records,electronic medical records|HL7=FHIR|medical coding=ICD-10,CPT coding|medical billing=revenue cycle,claims processing|patient care=direct care,bedside|registered nurse=RN license|CPR=BLS,ACLS|clinical research=clinical trials|case management|care coordination|pharmacy|phlebotomy|medical terminology|triage
accounting=general ledger,GAAP,bookkeeping|accounts payable|accounts receivable|payroll|financial reporting=financial statements|financial analysis=financial modeling,FP&A|forecasting|QuickBooks|SAP|Workday|procurement=purchasing|supply chain=logistics|inventory management=inventory control|grant management=grants
Salesforce|CRM|HubSpot|sales=business development|account management|customer service=customer support,client service|customer success|digital marketing=growth marketing,marketing campaigns|paid media=paid search,google ads,ppc,paid acquisition|SEO|content marketing|social media|copywriting|event planning|public speaking=presentations|technical writing=technical documentation
UX design=user experience|UI design=user interface|Figma|Adobe Creative Suite=photoshop,illustrator,indesign|AutoCAD|SolidWorks|Six Sigma=lean six sigma|lean manufacturing|OSHA=workplace safety|HVAC|welding|forklift|CDL|scheduling|data entry|Microsoft Office=ms office,microsoft 365,office 365|curriculum development=lesson planning|classroom management|training=training programs,trained staff|bilingual=fluent in spanish`;

export const skills = raw.trim().split(/[|\n]/).map((x) => {
  const [name, alt] = x.split('=');
  const terms = [name, ...(alt ? alt.split(',') : [])].map((t) => t.trim());
  const re = new RegExp(`(?<![A-Za-z0-9+#])(?:${terms.map((t) => escapeRe(t).replace(/[ -]/g, '[ -]')).join('|')})(?![A-Za-z0-9#]|\\+\\+)`, 'i');
  return { name: name.trim(), re };
});
// Ordinary words that are also product names only count when capitalized.
const CASED = new Set(['Excel', 'Oracle', 'Spark', 'Rust', 'Ruby', 'Chef', 'Puppet', 'Epic', 'React', 'Angular', 'Helm', 'Workday', 'Nexus', 'Git', 'CDL', 'SAP', 'SOX', 'Scala', 'Vue', 'Maven', 'Swift', 'Confluence', 'Lean', 'ELK']);
for (const s of skills) if (CASED.has(s.name)) s.re = new RegExp(s.re.source);

export const findSkills = (text) => skills.filter((s) => s.re.test(text || '')).map((s) => s.name);
export const hasSkill = (text, name) => skills.find((s) => s.name === name)?.re.test(text || '') ?? false;

// Having the first shows the second. It never works the other way round.
const IMPLIES = {
  'infrastructure as code': ['Terraform', 'CloudFormation', 'Bicep', 'Pulumi'], containers: ['Docker', 'Kubernetes', 'OpenShift'], 'CI/CD': ['Jenkins', 'GitHub Actions'], DevOps: ['DevSecOps', 'CI/CD'],
  monitoring: ['Prometheus', 'Grafana', 'Splunk', 'Datadog', 'Dynatrace', 'New Relic', 'observability'], compliance: ['HIPAA', 'SOC 2', 'PCI DSS', 'SOX', 'FedRAMP'],
  accounting: ['accounts payable', 'accounts receivable'], EHR: ['Epic', 'Cerner'], 'patient care': ['registered nurse'], CRM: ['Salesforce', 'HubSpot'],
};
export function shownSkills(text) {
  const out = new Set(findSkills(text));
  for (let i = 0; i < 2; i++) for (const [k, from] of Object.entries(IMPLIES)) if (from.some((f) => out.has(f))) out.add(k);
  return out;
}
