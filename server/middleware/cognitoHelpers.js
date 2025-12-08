// middleware/cognitoHelpers.js
import {
  CognitoIdentityProviderClient,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminUpdateUserAttributesCommand,
  AdminEnableUserCommand,
  AdminDisableUserCommand,
  ListUsersCommand,
  AdminAddUserToGroupCommand,
  AdminDeleteUserCommand, 
} from "@aws-sdk/client-cognito-identity-provider";

const REGION = process.env.COGNITO_REGION || "af-south-1";
const USER_POOL_ID = process.env.COGNITO_USER_POOL_ID;

export const cognitoClient = new CognitoIdentityProviderClient({
  region: REGION,
});

export async function createCognitoUser(email) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  console.log("[cognitoHelpers] Creating Cognito user for", email);

  const command = new AdminCreateUserCommand({
    UserPoolId: USER_POOL_ID,
    Username: email,
    UserAttributes: [
      { Name: "email", Value: email },
      { Name: "email_verified", Value: "true" },
    ],
    MessageAction: "SUPPRESS",
  });

  const result = await cognitoClient.send(command);
  return result.User;
}

export async function deleteCognitoUser(username) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  console.log("[cognitoHelpers] Deleting Cognito user:", username);

  const command = new AdminDeleteUserCommand({
    UserPoolId: USER_POOL_ID,
    Username: username,
  });

  return cognitoClient.send(command);
}

export async function getCognitoUser(username) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  const command = new AdminGetUserCommand({
    UserPoolId: USER_POOL_ID,
    Username: username,
  });

  return cognitoClient.send(command);
}

export async function updateCognitoUserAttributes(username, attributes = {}) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  const userAttributes = Object.entries(attributes).map(([Name, Value]) => ({
    Name,
    Value,
  }));

  const command = new AdminUpdateUserAttributesCommand({
    UserPoolId: USER_POOL_ID,
    Username: username,
    UserAttributes: userAttributes,
  });

  return cognitoClient.send(command);
}

export async function enableCognitoUser(username) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  const command = new AdminEnableUserCommand({
    UserPoolId: USER_POOL_ID,
    Username: username,
  });

  return cognitoClient.send(command);
}

export async function disableCognitoUser(username) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  const command = new AdminDisableUserCommand({
    UserPoolId: USER_POOL_ID,
    Username: username,
  });

  return cognitoClient.send(command);
}

export async function listCognitoUsers(limit = 60) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  const command = new ListUsersCommand({
    UserPoolId: USER_POOL_ID,
    Limit: limit,
  });

  const result = await cognitoClient.send(command);
  return result.Users || [];
}

/**
 * ensureCognitoUserAndGroup
 *
 *  - Ensures a Cognito user exists for the given email
 *  - Optionally updates name attributes
 *  - Optionally adds user to a Cognito group (e.g. TEACHER, STUDENT, etc.)
 *
 * Supports:
 *   ensureCognitoUserAndGroup("user@example.com", "TEACHER")
 *   ensureCognitoUserAndGroup({ email, fullName, group: "TEACHER" })
 *   ensureCognitoUserAndGroup({ email, fullName, role: "TEACHER" }) // role alias
 */
export async function ensureCognitoUserAndGroup(emailOrOptions, maybeGroup) {
  if (!USER_POOL_ID) {
    throw new Error("COGNITO_USER_POOL_ID not set in environment");
  }

  let email;
  let fullName = null;
  let group = null;

  if (typeof emailOrOptions === "string") {
    // Style: (email, group)
    email = emailOrOptions;
    group = maybeGroup || null;
  } else if (emailOrOptions && typeof emailOrOptions === "object") {
    // Style: ({ email, fullName, group }) or ({ email, fullName, role })
    const {
      email: emailField,
      fullName: fullNameField,
      group: groupField,
      role: roleField,
    } = emailOrOptions;

    email = emailField;
    fullName = fullNameField || null;

    // Prefer explicit group, then role, then fallback param
    group = groupField || roleField || maybeGroup || null;
  } else {
    throw new Error("Invalid arguments passed to ensureCognitoUserAndGroup");
  }

  if (!email) {
    throw new Error("Email is required for ensureCognitoUserAndGroup");
  }

  console.log(
    "[cognitoHelpers] ensureCognitoUserAndGroup called for",
    email,
    "group:",
    group
  );

  // 1. Ensure user exists
  let userExists = true;
  try {
    await getCognitoUser(email);
    console.log("[cognitoHelpers] Cognito user already exists:", email);
  } catch (err) {
    if (err.name === "UserNotFoundException") {
      userExists = false;
    } else {
      console.error("[cognitoHelpers] getCognitoUser failed:", err);
      throw err;
    }
  }

  if (!userExists) {
    try {
      await createCognitoUser(email);
      console.log("[cognitoHelpers] Cognito user created:", email);
    } catch (err) {
      console.error("[cognitoHelpers] createCognitoUser failed:", err);
      throw err;
    }
  }

  // 2. Optionally update name attributes
  if (fullName && fullName.trim()) {
    try {
      await updateCognitoUserAttributes(email, {
        name: fullName.trim(),
        "custom:full_name": fullName.trim(),
      });
      console.log(
        "[cognitoHelpers] Updated full_name attributes for",
        email,
        "=>",
        fullName
      );
    } catch (err) {
      console.warn(
        "[cognitoHelpers] Failed to update full_name attributes:",
        err.name,
        err.message
      );
    }
  }

  // 3. Optionally add user to group
  if (group) {
    try {
      const addToGroupCommand = new AdminAddUserToGroupCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        GroupName: group,
      });

      await cognitoClient.send(addToGroupCommand);
      console.log(
        `[cognitoHelpers] Added user ${email} to Cognito group ${group}`
      );
    } catch (err) {
      console.error(
        `[cognitoHelpers] Failed to add user ${email} to group ${group}:`,
        err.name,
        err.message
      );
      throw err;
    }
  }

  return { username: email, group };
}
