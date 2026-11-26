/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Component registry module - provides component definitions, catalog management,
 * and registration API for the xtform extension.
 */

// Export all types and utilities from definitions
export type {
	PropertyEditorKind,
	ComponentPropertyDefinition,
	ComponentCategory,
	NodeTemplate,
	ComponentDefinition,
	ComponentOverride,
	CatalogFile,
	CatalogSnapshot,
	ParsedCatalogFile,
	ComponentGroup,
	ApiValueType,
	ComponentAgentInfo,
	ApiComponentDefinition
} from './definitions';

export {
	parseCatalogFile,
	mergeComponents,
	mergeCategories,
	resolveSnapshot,
	toApiDefinition,
	listApiDefinitions,
	getEditableProperties,
	createNodeFromDefinition
} from './definitions';

// Export the registry service
export { ComponentRegistry } from './registry';
