export interface PrRef {
	owner: string;
	repo: string;
	number: number;
}

export const PR_FIELDS_FRAGMENT = `
fragment PrFields on PullRequest {
  number
  url
  title
  state
  isDraft
  mergeable
  createdAt
  updatedAt
  closedAt
  mergedAt
  additions
  deletions
  changedFiles
  baseRefName
  headRefName
  reviewDecision
  author {
    login
  }
  repository {
    name
    nameWithOwner
    owner {
      login
    }
  }
  labels(first: 15) {
    nodes {
      name
    }
  }
  reviewRequests(first: 15) {
    nodes {
      requestedReviewer {
        __typename
        ... on User {
          login
        }
      }
    }
  }
  latestOpinionatedReviews(first: 20) {
    nodes {
      author {
        login
      }
      state
      submittedAt
    }
  }
  reviews(last: 15) {
    nodes {
      author {
        login
      }
      state
      submittedAt
    }
  }
  commits(last: 1) {
    nodes {
      commit {
        statusCheckRollup {
          state
          contexts(first: 25) {
            nodes {
              __typename
              ... on CheckRun {
                name
                status
                conclusion
                detailsUrl
              }
              ... on StatusContext {
                context
                state
                targetUrl
              }
            }
          }
        }
      }
    }
  }
}
`;

export const VIEWER_QUERY = `
query Viewer {
  viewer {
    login
  }
}
`;

export const SEARCH_PRS_QUERY = `
${PR_FIELDS_FRAGMENT}
query SearchPullRequests($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
    pageInfo {
      hasNextPage
      endCursor
    }
    nodes {
      __typename
      ...PrFields
    }
  }
}
`;

export const SINGLE_PR_QUERY = `
${PR_FIELDS_FRAGMENT}
query SinglePullRequest($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      ...PrFields
    }
  }
}
`;

function escapeGraphqlString(value: string): string {
	return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function buildBatchPrQuery(refs: PrRef[]): {
	query: string;
	aliasToIndex: Array<{ alias: string; index: number }>;
} {
	const aliasToIndex: Array<{ alias: string; index: number }> = [];
	const fields: string[] = [];

	refs.forEach((ref, index) => {
		const alias = `pr_${index}`;
		aliasToIndex.push({ alias, index });
		const owner = escapeGraphqlString(ref.owner);
		const repo = escapeGraphqlString(ref.repo);
		fields.push(
			`  ${alias}: repository(owner: "${owner}", name: "${repo}") {\n    pullRequest(number: ${ref.number}) {\n      ...PrFields\n    }\n  }`,
		);
	});

	const query = `${PR_FIELDS_FRAGMENT}\nquery BatchPullRequests {\n${fields.join("\n")}\n}\n`;
	return { query, aliasToIndex };
}
